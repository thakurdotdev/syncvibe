/**
 * Pure rules that fit a song's shared play-next list to one listener. No database or cache
 * access lives here, so the rules can be unit tested.
 */
import { cleanTitle } from './play-next.scoring';

export interface PastListen {
  lastPlayedAt: Date;
  playedCount: number;
  skipCount: number;
  completionRate?: number;
}

export interface Candidate {
  songId: string;
  name: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Played this recently, a song is still fresh in mind and would only repeat. */
const RECENT_DAYS = 3;
export const recentlyPlayed = (listen: PastListen | undefined, now: Date) =>
  !!listen &&
  listen.playedCount > 0 &&
  now.getTime() - new Date(listen.lastPlayedAt).getTime() < RECENT_DAYS * DAY_MS;
/** One song the listener knows after every few new ones: enough to feel familiar, no more. */
// The seed's vetted pool defines the listening context, including language and station.
export function contextTaste<
  T extends PastListen & { songId: string; liked?: boolean; language?: string },
>(listens: T[], ids: Set<string>, language: string) {
  const local = listens.filter(
    (x) =>
      ids.has(x.songId) &&
      x.language?.toLowerCase() === language.toLowerCase() &&
      !isMostlySkipped(x)
  );
  const loyal = local.filter(
    (x) =>
      x.liked ||
      (x.playedCount >= 2 && (x.completionRate ?? 0) >= 60 && x.skipCount * 2 < x.playedCount)
  ).length;
  return {
    local,
    familiarShare: local.length < 3 ? 0.2 : Math.min(0.5, 0.25 + (loyal / local.length) * 0.5),
  };
}

/** A one-word title ("Baarish") is shared by too many unrelated songs to block them all. */
const isDistinctTitle = (title: string): boolean => title.split(' ').length >= 2;

/** Titles that block other versions of a disliked song: remixes, lofi, "From the film" copies. */
export const blockedTitlesOf = (dislikedNames: Iterable<string>): Set<string> => {
  const titles = new Set<string>();
  for (const name of dislikedNames) {
    const title = cleanTitle(name);
    if (title && isDistinctTitle(title)) titles.add(title);
  }
  return titles;
};

const isMostlySkipped = (listen: PastListen): boolean =>
  listen.skipCount > 0 &&
  (listen.skipCount >= listen.playedCount ||
    (listen.skipCount >= 2 && listen.skipCount * 3 >= listen.playedCount * 2));

/**
 * The list for one listener, in the shared order where possible: songs they haven't heard
 * lead, with one they know but haven't played lately after every few. Disliked songs and
 * songs they keep skipping never appear. Songs played in the last few days only fill the end
 * when nothing else is left, so autoplay never runs dry.
 */
export const personalizePlayNext = ({
  candidates,
  familiarShare = 0.2,
  history,
  dislikedIds,
  blockedTitles,
  now,
  limit,
}: {
  candidates: Candidate[];
  familiarShare?: number;
  history: Map<string, PastListen>;
  dislikedIds: Set<string>;
  blockedTitles: Set<string>;
  now: Date;
  limit: number;
}): string[] => {
  const fresh: string[] = [];
  const familiar: string[] = [];
  const recent: Array<{ songId: string; lastPlayedAt: number }> = [];

  for (const { songId, name } of candidates) {
    if (dislikedIds.has(songId) || blockedTitles.has(cleanTitle(name))) continue;
    const listen = history.get(songId);
    if (!listen) {
      fresh.push(songId);
      continue;
    }
    if (isMostlySkipped(listen)) continue;
    const playedAt = new Date(listen.lastPlayedAt).getTime();
    if (recentlyPlayed(listen, now)) {
      recent.push({ songId, lastPlayedAt: playedAt });
    } else {
      familiar.push(songId);
    }
  }

  // Only compete for familiar slots. Starts without sustained listening earn no repeat bonus.
  const preference = (id: string) => {
    const item = history.get(id)!;
    const completion = Math.min(100, Math.max(0, item.completionRate ?? 0)) / 100;
    const repeats = Math.max(0, item.playedCount - item.skipCount - 1);
    return (
      completion * Math.min(4, repeats + 1) - (3 * item.skipCount) / Math.max(1, item.playedCount)
    );
  };
  familiar.sort((a, b) => preference(b) - preference(a));
  const result: string[] = [];
  while (result.length < limit && (fresh.length > 0 || familiar.length > 0)) {
    const familiarTurn =
      Math.floor((result.length + 1) * familiarShare) > Math.floor(result.length * familiarShare);
    const next =
      (familiarTurn ? familiar.shift() : fresh.shift()) ?? fresh.shift() ?? familiar.shift();
    result.push(next!);
  }
  // Longest ago first: the song from this morning is the last thing worth hearing again.
  recent.sort((a, b) => a.lastPlayedAt - b.lastPlayedAt);
  for (const { songId } of recent) {
    if (result.length >= limit) break;
    result.push(songId);
  }
  return result;
};

export type Steer = 'more' | 'different' | `mood:${string}`;

export interface SteerCandidate {
  songId: string;
  singer: string;
  album: string;
  mood: string | null;
  affinity?: number;
  sessionFit?: number;
  recent?: boolean;
}

/**
 * Reorders the next songs by what the listener did this session and asked for. Two quick skips of
 * an artist push the rest of that artist to the end; artists played to the end move up a little.
 * "more" brings the playing song's singers and album forward, "different" moves them back, and a
 * mood brings songs of that mood forward. Nothing is dropped, so autoplay never runs dry.
 */
export const steerPlayNext = ({
  candidates,
  baseSingers,
  baseAlbum,
  skippedArtists,
  finishedArtists,
  steer,
}: {
  candidates: SteerCandidate[];
  baseSingers: Set<string>;
  baseAlbum: string;
  /** Normalised artist name to how many of their songs were skipped quickly this session. */
  skippedArtists: Map<string, number>;
  finishedArtists: Set<string>;
  steer?: Steer | null;
}): string[] => {
  const steerMood = steer?.startsWith('mood:') ? steer.slice('mood:'.length) : null;
  const score = (candidate: SteerCandidate, index: number): number => {
    const isBase =
      baseSingers.has(candidate.singer) || (!!baseAlbum && candidate.album === baseAlbum);
    // Preference may break a close tie, but cannot pull a distant match to the top.
    let value = -index + 4 * (candidate.affinity ?? 0) + (candidate.sessionFit ?? 0);
    if (candidate.recent) value -= 2000;
    if ((skippedArtists.get(candidate.singer) ?? 0) >= 2) value -= 1000;
    else if (skippedArtists.has(candidate.singer)) value -= 0.9;
    else if (finishedArtists.has(candidate.singer)) value += 3;
    if (steer === 'more' && isBase) value += 500;
    if (steer === 'different' && isBase) value -= 500;
    if (steerMood && candidate.mood === steerMood) value += 500;
    return value;
  };
  return candidates
    .map((candidate, index) => ({ songId: candidate.songId, value: score(candidate, index) }))
    .sort((a, b) => b.value - a.value)
    .map((item) => item.songId);
};

// Apply spacing after preference scoring and playback exclusions, using actual primary credits.
export function spaceTracks<T extends Record<string, unknown>>(
  songs: T[],
  deferred = new Set<string>(),
  traits = new Map<string, number[]>(),
  artistOf?: (id: string) => string
) {
  const pool = songs.map((song) => {
    const credits = song.artist_map as { primary_artists?: { name?: string }[] } | undefined;
    return {
      song,
      deferred: deferred.has(String(song.id)),
      artist:
        credits?.primary_artists?.[0]?.name?.trim().toLowerCase() || artistOf?.(String(song.id)),
      traits: traits.get(String(song.id)),
      album: song.album_id,
    };
  });
  const result: typeof pool = [];
  while (pool.length) {
    const last = result.at(-1);
    // Anchor transitions to the recent sequence so a succession of small steps
    // cannot drift too far from the opening track.
    const anchors = [result[0], ...result.slice(-3)].filter(
      (x, i, all) => x?.traits && all.indexOf(x) === i
    );
    const counts = new Map<string, number>();
    const tier = pool.filter((item) => item.deferred === pool[0]!.deferred);
    for (const { artist } of tier) if (artist) counts.set(artist, (counts.get(artist) ?? 0) + 1);
    // Save enough alternatives to separate the most frequent remaining artist.
    const dominant = [...counts].find(([, n]) => n > tier.length / 2)?.[0];
    const penalty = (item: (typeof pool)[number], index: number) => {
      let jump = 0;
      if (last?.traits && item.traits) {
        // Relative anger, sadness, dance and excitement projections.
        for (const k of [0, 1, 2, 4]) jump += Math.abs(last.traits[k]! - item.traits[k]!);
        jump = Math.min(6, Math.max(0, jump - 2));
      }
      if (item.traits && anchors.length > 1) {
        let drift = 0;
        for (const k of [0, 1, 2, 3, 4, 7, 8]) {
          const mean = anchors.reduce((sum, x) => sum + x!.traits![k]!, 0) / anchors.length;
          drift += Math.abs(mean - item.traits[k]!);
        }
        jump += Math.min(3, Math.max(0, (drift - 3) * 0.45));
      }
      return (
        index * 0.6 +
        jump +
        (item.artist && item.artist === last?.artist ? 14 : 0) +
        (dominant && item.artist !== dominant && last ? 7 : 0) +
        (item.album && item.album === last?.album ? 2 : 0)
      );
    };
    let best = 0;
    if (last)
      for (let i = 1; i < pool.length; i++) {
        if (i >= 6 && pool[best]!.artist !== last.artist) break;
        if (
          pool[i]!.deferred === pool[0]!.deferred &&
          penalty(pool[i]!, i) < penalty(pool[best]!, best)
        )
          best = i;
      }
    result.push(pool.splice(best, 1)[0]!);
  }
  return result.map((item) => item.song);
}

export interface QueueExposure {
  seed: string;
  ids: string[];
  at: number;
}

// Only remember the top few suggestions. Retrying the same seed should be stable.
export function priorQueues(history: QueueExposure[], seed: string, now: number) {
  return history
    .filter((row) => row.seed !== seed && now - row.at < 2 * 60 * 60 * 1000)
    .slice(0, 8);
}
export function exposurePenalty(history: QueueExposure[], id: string) {
  let points = 0;
  for (const row of history) {
    const rank = row.ids.indexOf(id);
    if (rank >= 0) points += rank === 0 ? 8 : 3;
  }
  return Math.min(12, points);
}
