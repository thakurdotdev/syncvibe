import { QueryTypes, type Transaction } from 'sequelize';
import sequelize from '@/utils/sequelize';
import { getDislikes } from '../../music/services/dislike.service';
import { loadProfile } from '../../music/services/listener.service';
import { getRecommendationsForUser } from '../../music/services/recommendation.service';
import { moodByKey } from '../../music/services/moods';
import { normalize, cleanTitle } from '../../music/services/play-next.scoring';
import { withoutBlockedArtists } from '../../music/services/artist-block.logic';
import { interleave } from './mix.logic';
import type { Selection } from './music.logic';
import {
  searchCatalog,
  catalogMatch,
  withTrigrams,
} from '../../music/services/catalog-search.service';
import { chooseTitle, rankMix, type Rank } from './ranking.service';

type SongData = Record<string, unknown>;

function hasPerformer(song: SongData, artist: string) {
  const map = song.artist_map as SongData | undefined;
  const matches = (credits: unknown, primary: boolean) =>
    Array.isArray(credits) &&
    credits.some((credit) => {
      const role = normalize(String(credit?.role ?? ''));
      return (
        normalize(String(credit?.name ?? '')) === normalize(artist) &&
        (role.includes('singer') || (primary && !/lyricist|actor|starring/.test(role)))
      );
    });
  return matches(map?.primary_artists, true) || matches(map?.artists, false);
}

// Artist, title and spelling attempts share one profile, scoped to this request.
export function musicSelector(userId: number, rank?: Rank) {
  let profile: ReturnType<typeof loadProfile> | undefined;
  const getProfile = () => (profile ??= loadProfile(userId));
  let hadTitleCandidates = false;
  const rankTitle: Rank = async (songs, intent) => {
    hadTitleCandidates = true;
    return rank ? rank(songs, intent) : null;
  };
  return async (filters: Selection, match?: 'exactArtist', hints: string[] = []) => {
    // Don't reinterpret an ambiguous or declined title as an artist credit.
    if (match === 'exactArtist' && hadTitleCandidates) return [];
    if (filters.title || filters.personal)
      return selectMusic(userId, filters, match, getProfile, rankTitle);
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
    if (rerank) return rankMix(groups, filters.limit, hints, rank);
    return interleave(groups, filters.limit, (song) =>
      cleanTitle(String(song.name ?? song.title ?? ''))
    );
  };
}

export async function selectMusic(
  userId: number,
  filters: Selection,
  match?: 'exactArtist',
  getProfile = () => loadProfile(userId),
  rank?: Rank
): Promise<SongData[]> {
  if (filters.personal) return (await getRecommendationsForUser(userId, filters.limit)).songs;
  const mood = filters.mood && moodByKey(filters.mood);
  // Apply artist and mood together before limiting. A general station caps each singer at two.
  const conditions = [`s."songData" #>> '{download_url,0,link}' IS NOT NULL`];
  if (filters.artists.length) {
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
  if (filters.language) conditions.push('s.language = :language');
  const title = filters.title && catalogMatch('title');
  if (title) conditions.push(title.predicate);
  if (mood)
    conditions.push(`EXISTS (
      SELECT 1 FROM editorial_playlist_songs ps
      JOIN editorial_playlists p ON p.id = ps."playlistId"
      WHERE ps."songId" = s."songId" AND NOT p."isSingleArtist" AND p.name ~* :pattern
    )`);
  const read = (transaction?: Transaction) =>
    sequelize.query<{ songData: SongData }>(
      `
      SELECT s."songData" FROM songs s WHERE ${conditions.join(' AND ')}
      ORDER BY ${title ? title.score + ' DESC,' : ''}
      CASE WHEN s."songData"->>'play_count' ~ '^[0-9]+$' THEN (s."songData"->>'play_count')::bigint ELSE 0 END DESC, s.id
      LIMIT 300`,
      {
        transaction,
        type: QueryTypes.SELECT,
        replacements: {
          credit: filters.artists[0] ?? null,
          artists:
            match === 'exactArtist'
              ? filters.artists
              : filters.artists.map((name) => '%' + name + '%'),
          language: filters.language,
          title: filters.title,
          pattern: mood ? mood.pattern : null,
        },
      }
    );
  const [rows, profile] = await Promise.all([title ? withTrigrams(read) : read(), getProfile()]);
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
    const key = filters.title ? id : title;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (filters.title)
    return (await chooseTitle(filters.title, eligible, rank)).slice(0, filters.limit);
  return eligible
    .sort((a, b) => Number(recent.has(String(a.id))) - Number(recent.has(String(b.id))))
    .slice(0, filters.limit);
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
