import type { ProfileListen } from '../../music/services/listener.service';
import { devotionalTitle } from '../../music/services/moods';
import { cleanTitle, normalize } from '../../music/services/play-next.scoring';

const devotional = new RegExp(devotionalTitle, 'iu');
type Track = Record<string, unknown>;

// Starting playback increments playedCount before the listener hears a single note.
export function meaningfulPlays(item: ProfileListen) {
  const nonSkips = item.playedCount - (item.skipCount ?? 0);
  if (nonSkips <= 0 || (item.skipCount > 0 && item.skipCount >= nonSkips)) return 0;
  const heard =
    item.totalPlayTime == null ? nonSkips : Math.min(nonSkips, Math.floor(item.totalPlayTime / 30));
  return heard >= 2 || item.liked ? heard : 0;
}

function group(song: Track, mood?: string) {
  const language = normalize(String(song.language ?? ''));
  const id = String(song.id);
  if (!language || language === 'unknown') return id;
  const title = String(song.name ?? song.title ?? '');
  if (devotional.test(title + ' ' + String(song.album ?? ''))) mood = 'devotional';
  const credits = song.artist_map as
    | { primary_artists?: { id?: string; name?: string }[] }
    | undefined;
  const singer = credits?.primary_artists?.[0];
  // Missing mood labels are not a reason to combine every unclassified track.
  const artist = singer?.id || normalize(singer?.name);
  const category = mood || (artist ? 'artist:' + artist : 'track:' + id);
  return language + ':' + category;
}

export function listeningMix(
  songs: Track[],
  moods: Map<string, string>,
  weights: Map<string, number>,
  limit: number,
  historyOnly: boolean
) {
  const groups = new Map<string, { songs: Track[]; score: number; seen: Set<string> }>();
  for (const song of songs) {
    const id = String(song.id);
    const plays = weights.get(id) ?? 0;
    if (historyOnly && !plays) continue;
    const key = group(song, moods.get(id));
    const bucket = groups.get(key) ?? { songs: [] as Track[], score: 0, seen: new Set<string>() };
    const title = cleanTitle(String(song.name ?? song.title ?? '')) || id;
    if (bucket.seen.has(title)) continue;
    bucket.seen.add(title);
    // Compare the strongest few tracks so a large category can't win on size alone.
    if (bucket.songs.length < 5) bucket.score += plays || 0.25;
    bucket.songs.push(song);
    groups.set(key, bucket);
  }
  const best = [...groups.values()].sort((a, b) => b.score - a.score)[0];
  return best?.songs.slice(0, limit) ?? [];
}
