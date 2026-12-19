import { measure } from './timing';
import { QueryTypes, type Transaction } from 'sequelize';
import sequelize from '@/utils/sequelize';
import { currentThemes } from '../../music/services/themes.service';
import { getDislikes } from '../../music/services/dislike.service';
import { loadProfile, loadSongData } from '../../music/services/listener.service';
import { getRecommendationsForUser } from '../../music/services/recommendation.service';
import {
  devotionalMatch,
  devotionalTitle,
  editorialMatch,
  moodByKey,
} from '../../music/services/moods';
import { normalize, cleanTitle } from '../../music/services/play-next.scoring';
import { artistIdsOf, withoutBlockedArtists } from '../../music/services/artist-block.logic';
import { engagement, artistWeights } from '../../music/services/recommendation.scoring';
import { songMoods } from '../../music/services/mood.service';
import { listeningMix, meaningfulPlays } from './listening-mix.logic';
import { interleave } from './mix.logic';
import { validateSelection, type Selection } from './music.logic';
import { privateRequest } from './privacy.logic';
import {
  searchCatalog,
  catalogMatch,
  withTrigrams,
} from '../../music/services/catalog-search.service';
import { chooseTitle, rankMix, type Rank } from './ranking.service';

type CatalogSelection = Selection & { sourcePlaylistId?: number };
type SongData = Record<string, unknown>;

function hasPerformer(song: SongData, artist: string) {
  const map = song.artist_map as SongData | undefined;
  const matches = (credits: unknown, primary: boolean) =>
    Array.isArray(credits) &&
    credits.some((credit) => {
      const role = normalize(String(credit?.role ?? ''));
      return (
        normalize(String(credit?.name ?? '')) === normalize(artist) &&
        (/singer|vocalist/.test(role) ||
          (primary && !/lyricist|actor|starring|composer|director|producer/.test(role)))
      );
    });
  return (
    matches(map?.primary_artists, true) ||
    matches(map?.artists, false) ||
    matches(song.artists, true)
  );
}

// Keep ranking state separate, but share the in-flight profile across one request.
export function requestProfile(userId: number, load = loadProfile) {
  let profile: ReturnType<typeof loadProfile> | undefined;
  return () => (profile ??= load(userId));
}

export function musicSelector(
  userId: number,
  rank?: Rank,
  alternatives: readonly string[] = [],
  getProfile = requestProfile(userId)
) {
  let hadTitleCandidates = false;
  const rankTitle: Rank = async (songs, intent) => {
    hadTitleCandidates = true;
    return rank ? rank(songs, intent) : null;
  };
  return async (
    filters: CatalogSelection,
    match?: 'exactArtist',
    hints: string[] = [],
    requireEveryArtist = false
  ) => {
    // Don't reinterpret an ambiguous or declined title as an artist credit.
    if (match === 'exactArtist' && hadTitleCandidates) return [];
    if (filters.title || filters.personal || filters.mostPlayed)
      return selectMusic(userId, filters, match, getProfile, rankTitle, alternatives);
    const rerank = rank && hints.length > 0;
    const limit = rerank ? Math.max(10, filters.limit) : filters.limit;
    const artists = [...new Set(filters.artists)];
    const groups = await Promise.all(
      (artists.length ? artists : [null]).map((artist) =>
        selectMusic(
          userId,
          { ...filters, limit, artists: artist ? [artist] : [] },
          match,
          getProfile
        )
      )
    );
    if (requireEveryArtist && groups.some((group) => !group.length)) return [];
    if (rerank) return rankMix(groups, filters.limit, hints, rank);
    return interleave(groups, filters.limit, (song) =>
      cleanTitle(String(song.name ?? song.title ?? ''))
    );
  };
}

// Routines reselect against today's listener profile. Never replay stored song data or writes.
export async function selectRoutine(userId: number, input: unknown) {
  const filters = validateSelection(input);
  if (
    !filters ||
    filters.playlist ||
    [...filters.artists, filters.album, filters.title].some(
      (value) => value && privateRequest(value)
    )
  )
    return null;
  if (!filters.personal) {
    const songs = await musicSelector(userId)(
      filters,
      filters.artists.length && !filters.title ? 'exactArtist' : undefined,
      [],
      true
    );
    return { filters, songs };
  }
  const [pool, dislikes] = await Promise.all([
    getRecommendationsForUser(userId, filters.limit),
    getDislikes(userId),
  ]);
  const songs = withoutBlockedArtists(pool.songs, dislikes.artistIds).filter(
    (song) =>
      song.id &&
      !dislikes.songIds.has(String(song.id)) &&
      !dislikes.titles.has(cleanTitle(String(song.name ?? song.title ?? '')))
  );
  if (songs.length) return { filters, songs };
  // Listeners without enough seeds still get taste-ranked, playable catalog tracks.
  return {
    filters,
    songs: await selectMusic(userId, { artists: [], limit: filters.limit }),
  };
}

async function readCatalog(
  userId: number | null,
  filters: CatalogSelection,
  match?: 'exactArtist'
) {
  const mood = filters.mood && moodByKey(filters.mood);
  // Apply catalog constraints before the popularity cutoff.
  const conditions = [`s."songData" #>> '{download_url,0,link}' IS NOT NULL`];
  if (filters.sourcePlaylistId !== undefined)
    conditions.push(`EXISTS (
      SELECT 1 FROM playlist_songs ps JOIN playlists p ON p.id = ps."playlistId"
      WHERE p.id = :sourcePlaylistId AND p."userId" = :userId
      AND (ps."songRefId" = s.id OR (ps."songRefId" IS NULL AND ps."songId" = s."songId"))
    )`);
  if (filters.title && filters.artists.length) {
    // The flattened artistNames column truncates credits after four entries.
    conditions.push(`EXISTS (
      SELECT 1 FROM jsonb_array_elements(
        coalesce(s."songData"#>'{artist_map,primary_artists}', '[]'::jsonb) ||
        coalesce(s."songData"#>'{artist_map,artists}', '[]'::jsonb) ||
        coalesce(s."songData"->'artists', '[]'::jsonb)
      ) a WHERE a->>'name' ILIKE ANY(ARRAY[:artists])
    )`);
  } else if (filters.artists.length) {
    // Song.extractArtistNames joins credits with ", ". Match whole entries for ambiguous names.
    const credit =
      match === 'exactArtist'
        ? `lower(:credit) = ANY(string_to_array(lower(s."artistNames"), ', '))`
        : `s."artistNames" ILIKE ANY(ARRAY[:artists])`;
    conditions.push(`(${credit} OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(s."songData"#>'{artist_map,primary_artists}') = 'array'
        THEN s."songData"#>'{artist_map,primary_artists}' ELSE '[]'::jsonb END
      ) a WHERE a->>'name' ILIKE ANY(ARRAY[:artists])
    ))`);
  }
  if (filters.album) conditions.push('lower(s."albumName") = lower(:album)');
  if (filters.likedOnly)
    conditions.push(
      'EXISTS (SELECT 1 FROM song_likes l WHERE l.song_ref_id = s.id AND l.user_id = :userId)'
    );
  if (filters.language) conditions.push('s.language = :language');
  if (filters.themes) {
    conditions.push('m.themes @> ARRAY[:primaryTheme]::text[]');
    if (filters.excludeThemes) conditions.push('NOT (m.themes && ARRAY[:excluded]::text[])');
  }
  const title = filters.title && catalogMatch('title');
  if (title) conditions.push(title.predicate);
  if (mood) conditions.push(mood.key === 'devotional' ? devotionalMatch : editorialMatch);
  const themeScore = filters.themes
    ? '(SELECT count(*)::int FROM unnest(m.themes) AS t(key) WHERE t.key IN (:themes))'
    : '0';
  const read = (transaction?: Transaction) =>
    sequelize.query<{ songData: SongData; relevance: number }>(
      `
      SELECT s."songData", ${themeScore} AS relevance FROM songs s ${filters.themes ? currentThemes : ''} WHERE ${conditions.join(' AND ')}
      ORDER BY relevance DESC, ${title ? title.score + ' DESC,' : ''}
      CASE WHEN s."songData"->>'play_count' ~ '^[0-9]+$' THEN (s."songData"->>'play_count')::bigint ELSE 0 END DESC, s.id
      LIMIT 300`,
      {
        transaction,
        type: QueryTypes.SELECT,
        replacements: {
          sourcePlaylistId: filters.sourcePlaylistId,
          primaryTheme: filters.themes?.[0],
          themes: filters.themes,
          excluded: filters.excludeThemes,
          credit: filters.artists[0] ?? null,
          artists:
            match === 'exactArtist' || filters.title
              ? filters.artists
              : filters.artists.map((name) => '%' + name + '%'),
          userId,
          album: filters.album,
          language: filters.language,
          title: filters.title,
          pattern: mood ? mood.pattern : null,
          devotionalTitle,
        },
      }
    );
  const done = measure('catalog');
  try {
    const rows = await (title ? withTrigrams(read) : read());
    done('ok');
    return rows;
  } catch (error) {
    done('error');
    throw error;
  }
}

// Anonymous discovery only sees playable public tracks. Signed-in searches follow Ask's
// artist, dislike, listening history and duplicate checks, without invoking its agent.
export async function discoverByTheme(userId: number | undefined, filters: Selection) {
  if (!filters.themes) return [];
  if (userId)
    return musicSelector(userId)(filters, filters.artists.length ? 'exactArtist' : undefined);
  if (filters.likedOnly || filters.excludeRecentDays) return [];
  const rows = await readCatalog(null, filters, 'exactArtist');
  return rows
    .map((row) => row.songData)
    .filter((song) => !filters.artists.length || filters.artists.some((a) => hasPerformer(song, a)))
    .slice(0, filters.limit);
}

export async function roomCatalog() {
  const rows = await readCatalog(null, { artists: [], limit: 300 });
  return rows.map((row) => row.songData);
}

export async function selectMusic(
  userId: number,
  filters: CatalogSelection,
  match?: 'exactArtist',
  getProfile = () => loadProfile(userId),
  rank?: Rank,
  alternatives: readonly string[] = []
): Promise<SongData[]> {
  if (filters.mostPlayed || filters.personal) {
    if (filters.sourcePlaylistId) return [];
    const { listens, dislikes } = await getProfile();
    const ranked = listens
      .filter(
        (item) =>
          !dislikes.songIds.has(item.songId) &&
          !dislikes.titles.has(cleanTitle(item.name)) &&
          !(item.artistId && dislikes.artistIds.has(item.artistId))
      )
      .map((item) => ({ item, plays: meaningfulPlays(item) }))
      .filter(({ plays }) => plays > 0)
      .sort(
        (a, b) =>
          b.plays - a.plays ||
          new Date(b.item.lastPlayedAt).getTime() - new Date(a.item.lastPlayedAt).getTime()
      );
    const weights = new Map(ranked.map(({ item, plays }) => [item.songId, plays]));
    const pool = filters.mostPlayed
      ? await loadSongData(ranked.slice(0, 150).map(({ item }) => item.songId))
      : (await getRecommendationsForUser(userId, Math.max(30, filters.limit))).songs;
    const songs = withoutBlockedArtists(pool, dislikes.artistIds).filter(
      (song) =>
        song.id && Array.isArray(song.download_url) && song.download_url.some((item) => item?.link)
    );
    const moods = await songMoods(songs.map((song) => String(song.id)));
    return listeningMix(songs, moods, weights, filters.limit, !!filters.mostPlayed);
  }
  const [rows, profile] = await Promise.all([readCatalog(userId, filters, match), getProfile()]);
  const cutoff = Date.now() - (filters.excludeRecentDays ?? 3) * 86400000;
  const recent = new Set(
    profile.listens
      .filter((item) => item.playedCount > 0 && new Date(item.lastPlayedAt).getTime() > cutoff)
      .map((item) => item.songId)
  );
  const seen = new Set<string>();
  const songs = withoutBlockedArtists(
    rows.map((row) => row.songData),
    profile.dislikes.artistIds
  );
  // Choose the preferred recording before collapsing duplicate titles in a mix.
  if (!filters.title) {
    const relevance = new Map(rows.map((row) => [row.songData, row.relevance]));
    const weights = artistWeights(profile.listens, new Date());
    const favourites = new Set(profile.taste?.artists.map((a) => a.id));
    const listens = new Map(profile.listens.map((item) => [item.songId, item]));
    const scores = new Map(
      songs.map((song) => {
        const id = String(song.id);
        const listen = listens.get(id);
        const primary = (song.artist_map as { primary_artists?: { name?: string }[] })
          ?.primary_artists?.[0];
        const affinity = weights.get(normalize(primary?.name)) ?? 0;
        const preferred = artistIdsOf(song).some((id) => favourites.has(id));
        const language =
          profile.taste?.languages.includes(normalize(String(song.language ?? ''))) ?? false;
        const history = listen?.liked
          ? 2
          : listen && listen.skipCount >= listen.playedCount
            ? -2
            : 0;
        return [
          song,
          (relevance.get(song) ?? 0) * 4 +
            affinity +
            Number(preferred) +
            Number(language) +
            history -
            (recent.has(id) ? 6 : 0),
        ];
      })
    );
    songs.sort((a, b) => scores.get(b)! - scores.get(a)!);
  }
  // Apply every listener restriction before building a provider shortlist.
  const eligible = songs.filter((song) => {
    const id = String(song.id);
    const title = cleanTitle(String(song.name ?? song.title ?? ''));
    if (
      !song.id ||
      !title ||
      profile.dislikes.songIds.has(id) ||
      profile.dislikes.titles.has(title) ||
      (filters.excludeRecentDays && recent.has(id))
    )
      return false;
    if (match === 'exactArtist' && !hasPerformer(song, filters.artists[0]!)) return false;
    if (filters.title && !filters.artists.every((name) => hasPerformer(song, name))) return false;
    const key = filters.title ? id : title;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (filters.title) {
    const preference = new Map(
      profile.listens
        .filter(
          (item) => item.liked || (item.playedCount >= 2 && item.skipCount < item.playedCount)
        )
        .map((item) => [item.songId, engagement(item)])
    );
    return (
      await chooseTitle(
        filters.title,
        eligible,
        rank,
        preference,
        filters.artists.length > 0,
        alternatives
      )
    ).slice(0, filters.limit);
  }
  return eligible.slice(0, filters.limit);
}

export async function searchAssistantCatalog(
  userId: number,
  q: string,
  limit: number,
  offset: number
) {
  const [rows, dislikes] = await Promise.all([
    searchCatalog(q, limit, offset, 'assistant'),
    getDislikes(userId),
  ]);
  return withoutBlockedArtists(
    rows.map((row) => row.songData),
    dislikes.artistIds
  ).filter((song) => {
    const title = cleanTitle(String(song.name ?? song.title ?? ''));
    return (
      song.id && title && !dislikes.songIds.has(String(song.id)) && !dislikes.titles.has(title)
    );
  });
}
