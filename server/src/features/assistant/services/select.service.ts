import { QueryTypes } from 'sequelize';
import sequelize from '@/utils/sequelize';
import { loadProfile } from '../../music/services/listener.service';
import { getRecommendationsForUser } from '../../music/services/recommendation.service';
import { moodByKey } from '../../music/services/moods';
import { normalize, cleanTitle } from '../../music/services/play-next.scoring';
import { withoutBlockedArtists } from '../../music/services/artist-block.logic';
import { interleave } from './mix.logic';
import type { Selection } from './music.logic';

// Speech recognition and catalog transliterations differ on the glide in Jia/Jiya.
function titleSpellings(title: string) {
  const original = normalize(title);
  const alternate = original.replace(/\bjiy?a\b/g, (word) => (word === 'jia' ? 'jiya' : 'jia'));
  return alternate === original ? [original] : [original, alternate];
}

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
export function musicSelector(userId: number) {
  let profile: ReturnType<typeof loadProfile> | undefined;
  const getProfile = () => (profile ??= loadProfile(userId));
  return async (filters: Selection, match?: 'exactArtist') => {
    if (filters.artists.length < 2 || filters.title)
      return selectMusic(userId, filters, match, getProfile);
    // At most four artists. Limit per artist before combining so one popular artist cannot crowd out the rest.
    const groups = await Promise.all(
      [...new Set(filters.artists)].map((artist) =>
        selectMusic(userId, { ...filters, artists: [artist] }, match, getProfile)
      )
    );
    return interleave(groups, filters.limit, (song) =>
      cleanTitle(String(song.name ?? song.title ?? ''))
    );
  };
}

export async function selectMusic(
  userId: number,
  filters: Selection,
  match?: 'exactArtist',
  getProfile = () => loadProfile(userId)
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
  const titles = filters.title ? titleSpellings(filters.title) : [];
  if (titles.length) conditions.push('s.name ILIKE ANY(ARRAY[:titles])');
  if (mood)
    conditions.push(`EXISTS (
      SELECT 1 FROM editorial_playlist_songs ps
      JOIN editorial_playlists p ON p.id = ps."playlistId"
      WHERE ps."songId" = s."songId" AND NOT p."isSingleArtist" AND p.name ~* :pattern
    )`);
  const [rows, profile] = await Promise.all([
    sequelize.query<{ songData: SongData }>(
      `
      SELECT s."songData" FROM songs s WHERE ${conditions.join(' AND ')}
      ORDER BY ${titles.length ? 'CASE WHEN lower(s.name) = :original THEN 0 WHEN lower(s.name) IN (:exactTitles) THEN 1 ELSE 2 END,' : ''}
      CASE WHEN s."songData"->>'play_count' ~ '^[0-9]+$' THEN (s."songData"->>'play_count')::bigint ELSE 0 END DESC, s.id
      LIMIT 300`,
      {
        type: QueryTypes.SELECT,
        replacements: {
          credit: filters.artists[0] ?? null,
          artists:
            match === 'exactArtist'
              ? filters.artists
              : filters.artists.map((name) => '%' + name + '%'),
          language: filters.language,
          original: titles[0] ?? null,
          exactTitles: titles,
          titles: titles.map((title) => title + '%'),
          pattern: mood ? mood.pattern : null,
        },
      }
    ),
    getProfile(),
  ]);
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
  // Check the actual playable payload, since indexed names and credits can be stale.
  const candidates = songs.flatMap((song) => {
    if (match === 'exactArtist' && !hasPerformer(song, filters.artists[0]!)) return [];
    if (!titles.length) return [{ song, rank: 0 }];
    const name = normalize(String(song.name ?? song.title ?? ''));
    const exact = titles.indexOf(name);
    const base = titles.indexOf(cleanTitle(name));
    if (exact < 0 && base < 0) return [];
    return [{ song, rank: exact >= 0 ? exact : titles.length + base }];
  });
  if (titles.length) candidates.sort((a, b) => a.rank - b.rank);
  return candidates
    .filter(({ song }) => {
      const id = String(song.id);
      const title = cleanTitle(String(song.name ?? song.title ?? ''));
      if (
        !song.id ||
        !title ||
        seen.has(title) ||
        profile.dislikes.songIds.has(id) ||
        profile.dislikes.titles.has(title) ||
        (filters.excludeRecentDays && recent.has(id))
      )
        return false;
      seen.add(title);
      return true;
    })
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(recent.has(String(a.song.id))) - Number(recent.has(String(b.song.id)))
    )
    .map(({ song }) => song)
    .slice(0, filters.limit);
}
