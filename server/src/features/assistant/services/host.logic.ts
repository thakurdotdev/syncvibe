import { artistIdsOf } from '../../music/services/artist-block.logic';
import { cleanTitle, normalize } from '../../music/services/play-next.scoring';
import { artistWeights } from '../../music/services/recommendation.scoring';
import type { ListenerProfile } from '../../music/services/listener.service';
import { privateRequest } from './privacy.logic';

export function hostRequest(input: unknown, host: number) {
  if (!input || typeof input !== 'object') return null;
  const { name, guestIds, deviceId } = input as Record<string, unknown>;
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 80 ||
    privateRequest(name) ||
    typeof deviceId !== 'string' ||
    !deviceId ||
    deviceId.length > 128 ||
    !Array.isArray(guestIds) ||
    !guestIds.length ||
    guestIds.length > 7 ||
    guestIds.some((id) => !Number.isSafeInteger(id) || id <= 0 || id === host) ||
    new Set(guestIds).size !== guestIds.length
  )
    return null;
  return { name: name.trim(), guestIds: guestIds as number[], deviceId };
}

type Track = Record<string, unknown>;
const singer = (song: Track) =>
  normalize(
    (song.artist_map as { primary_artists?: { name?: string }[] })?.primary_artists?.[0]?.name ?? ''
  );
type Taste = Pick<ListenerProfile, 'listens' | 'taste'>;

// Score shared preferences before individual favourites. No listener-specific reasons leave the server.
export function roomPicks(
  songs: Track[],
  profiles: Taste[],
  dislikes: ListenerProfile['dislikes'][],
  excluded: string[],
  limit: number,
  skipped?: Track
) {
  const now = new Date();
  const tastes = profiles.map(({ listens, taste }) => ({
    weights: artistWeights(listens, now),
    artists: new Set(taste.artists.map((a) => a.id)),
    languages: new Set(taste.languages),
  }));
  const seen = new Set(excluded);
  const avoid = skipped && singer(skipped);
  const ranked = songs
    .flatMap((song) => {
      const id = String(song.id ?? '');
      const title = cleanTitle(String(song.name ?? song.title ?? ''));
      const ids = artistIdsOf(song);
      if (
        !id ||
        !title ||
        seen.has(id) ||
        dislikes.some(
          (d) => d.songIds.has(id) || d.titles.has(title) || ids.some((i) => d.artistIds.has(i))
        )
      )
        return [];
      seen.add(id);
      const artist = singer(song);
      const scores = tastes.map(
        (t) =>
          (t.weights.get(artist) ?? 0) +
          Number(ids.some((i) => t.artists.has(i))) +
          0.5 * Number(t.languages.has(normalize(String(song.language ?? ''))))
      );
      const fit = scores.length
        ? scores.reduce((a, b) => a + b, 0) / scores.length + Math.min(...scores)
        : 0;
      return [{ song, title, artist, score: fit - (avoid && artist === avoid ? 6 : 0) }];
    })
    .sort((a, b) => b.score - a.score);
  const picks: Track[] = [];
  const titles = new Set<string>();
  const artists = new Set<string>();
  for (const diverse of [true, false]) {
    for (const item of ranked) {
      if (picks.length >= limit) return picks;
      if (titles.has(item.title) || (diverse && item.artist && artists.has(item.artist))) continue;
      titles.add(item.title);
      artists.add(item.artist);
      picks.push(item.song);
    }
  }
  return picks;
}
