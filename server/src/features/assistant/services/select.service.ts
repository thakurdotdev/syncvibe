import { QueryTypes } from 'sequelize';
import sequelize from '@/utils/sequelize';
import { loadProfile } from '../../music/services/listener.service';
import { getRecommendationsForUser } from '../../music/services/recommendation.service';
import { moodByKey } from '../../music/services/moods';
import { cleanTitle } from '../../music/services/play-next.scoring';
import { withoutBlockedArtists } from '../../music/services/artist-block.logic';
import { interleave } from './mix.logic';
import type { Selection } from './music.logic';

type SongData = Record<string, unknown>;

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
  if (filters.title) conditions.push('s.name ILIKE :title');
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
      ORDER BY CASE WHEN s."songData"->>'play_count' ~ '^[0-9]+$' THEN (s."songData"->>'play_count')::bigint ELSE 0 END DESC, s.id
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
          title: '%' + filters.title + '%',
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
  return songs
    .filter((song) => {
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
    .sort((a, b) => Number(recent.has(String(a.id))) - Number(recent.has(String(b.id))))
    .slice(0, filters.limit);
}
