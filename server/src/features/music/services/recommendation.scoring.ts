/**
 * Pure rules for "Made for you". No database or cache access lives here, so the rules can be
 * unit tested and changed without touching how songs are fetched.
 */
import { cleanTitle, normalize } from './play-next.scoring';

export interface Listen {
  songId: string;
  name: string;
  artist: string;
  playedCount: number;
  /** Percent of the last play. 0 on rows from older clients, which never reported it. */
  completionRate: number;
  skipCount: number;
  /** When it was last played, or liked for a liked song never played. */
  lastPlayedAt: Date;
  liked?: boolean;
  language?: string;
}

export interface Seed {
  songId: string;
  weight: number;
}

export interface Fused {
  songId: string;
  score: number;
  /** The seed that did most to bring it in, to say why it's there. */
  seedId: string;
  sources: number;
  bestRank: number;
}

export interface Pick<T = unknown> {
  songId: string;
  name: string;
  artist: string;
  /** 0 to 1 within its kind. */
  score: number;
  kind: 'new' | 'favourite';
  song: T;
  /** Shown under the song: "Because you played …". */
  reason?: string;
  source?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Taste drifts, so a play counts half as much after this long. */
const RECENCY_HALF_LIFE_DAYS = 30;
const MAX_SEEDS = 12;
/** One binge on a single artist shouldn't decide the whole list. */
const MAX_SEEDS_PER_ARTIST = 2;
const RELATED_PER_SEED = 40;
/** Flattens rank so a song related to several seeds beats the top match of one. */
const RANK_SMOOTHING = 15;
const FAVOURITE_MIN_PLAYS = 3;
/** A favourite played more recently than this is still in rotation and needs no reminder. */
const FAVOURITE_REST_DAYS = 14;
const FAVOURITE_SHARE = 0.25;
const MAX_PER_ARTIST = 2;
/** How far the day's draw can move a song: enough to rotate the list, not to bury the best. */
const DAILY_SPREAD = 0.12;
const LIKED_ENGAGEMENT = 3;
const LIKED_BOOST = 1.5;

const daysSince = (date: Date, now: Date): number =>
  Math.max(now.getTime() - new Date(date).getTime(), 0) / DAY_MS;

/** How much the listener likes a song, from how they played it and regardless of when. */
export const engagement = (listen: Listen): number => {
  const plays = Math.log2(1 + Math.max(listen.playedCount, 1));
  const completion = listen.completionRate > 0 ? 0.5 + listen.completionRate / 100 : 1;
  const skipShare = Math.min(listen.skipCount / Math.max(listen.playedCount, 1), 1);
  const played = plays * completion * (1 - 0.8 * skipShare);
  // A like says more than plays do: worth a song replayed about seven times, and then some.
  return listen.liked ? Math.max(played, LIKED_ENGAGEMENT) * LIKED_BOOST : played;
};

/** A liked song is never written off for being skipped; the like is the clearer signal. */
const isMostlySkipped = (listen: Listen): boolean =>
  !listen.liked && listen.skipCount > 0 && listen.skipCount >= listen.playedCount;

// A history row is created on start. Wait for listening evidence before treating it as taste.
export function homeListens<T extends Listen & { totalPlayTime?: number | null }>(
  listens: T[]
): T[] {
  return listens.flatMap((listen) => {
    const completed = listen.completionRate >= 70;
    const nonSkips = Math.max(0, listen.playedCount - listen.skipCount);
    const heard =
      listen.totalPlayTime == null
        ? nonSkips
        : Math.min(nonSkips, Math.max(Number(completed), Math.floor(listen.totalPlayTime / 30)));
    if (
      !listen.liked &&
      (heard <= listen.skipCount || (heard < 2 && !completed && (listen.totalPlayTime ?? 0) < 60))
    )
      return [];
    return [{ ...listen, playedCount: heard + listen.skipCount }];
  });
}

// A rolling clock window works across midnight without knowing the device timezone.
// Count days, so looping a song in one sitting cannot establish a routine.
export function routineSongs(events: { songId: string; startedAt: Date }[]): Set<string> {
  const times = new Map<string, number[]>();
  for (const { songId, startedAt } of events) {
    const group = times.get(songId) ?? [];
    group.push(startedAt.getTime());
    times.set(songId, group);
  }
  const routines = new Set<string>();
  const hour = DAY_MS / 24;
  for (const [id, group] of times) {
    if (group.length < 4) continue;
    for (const start of new Set(group.map((t) => Math.floor((t % DAY_MS) / hour) * hour))) {
      const days = new Set<number>();
      const matches = new Set<number>();
      for (const t of group) {
        const day = Math.floor((t - start) / DAY_MS);
        days.add(day);
        if ((t - start) % DAY_MS < 3 * hour) matches.add(day);
      }
      if (
        matches.size >= 4 &&
        matches.size >= days.size * 0.8 &&
        group.filter((t) => (t - start) % DAY_MS < 3 * hour).length >= group.length * 0.8
      ) {
        routines.add(id);
        break;
      }
    }
  }
  return routines;
}

/** Discovery needs evidence across titles. Favourites still use full replay counts. */
export function homeDiscovery(
  listens: Listen[],
  now: Date,
  moods: Map<string, string>,
  routines: Set<string>
) {
  const evidence = listens
    .map((listen) => {
      const recent = 0.5 ** (daysSince(listen.lastPlayedAt, now) / RECENCY_HALF_LIFE_DAYS);
      const routine = routines.has(listen.songId) && !listen.liked;
      const weight =
        Math.min(
          engagement(listen),
          listen.liked ? LIKED_ENGAGEMENT * LIKED_BOOST : LIKED_ENGAGEMENT
        ) *
        recent *
        (routine ? 0.25 : 1);
      return { listen, weight, breadth: routine ? 0 : recent };
    })
    .sort((a, b) => b.weight - a.weight);
  const titles = new Set<string>();
  const artists = new Map<string, number>();
  const groups = new Map<string, number>();
  const distinct = evidence.filter(({ listen, breadth }) => {
    const title = cleanTitle(listen.name);
    if (!title || titles.has(title)) return false;
    titles.add(title);
    const artist = normalize(listen.artist);
    const mood = moods.get(listen.songId);
    if (artist) artists.set(artist, (artists.get(artist) ?? 0) + breadth);
    if (mood) groups.set(mood, (groups.get(mood) ?? 0) + breadth);
    return true;
  });
  // The first title can suggest neighbours, but can't establish artist or mood affinity alone.
  const support = (count = 0, target = 5) => Math.min(1, Math.max(0, count - 1) / target);
  const weights = new Map<string, number>();
  for (const [artist, count] of artists) if (count > 1) weights.set(artist, support(count));
  const ranked = distinct
    .map(({ listen, weight }) => {
      const mood = moods.get(listen.songId);
      const moodSupport = mood ? support(groups.get(mood), 19) : 0;
      const artistSupport = weights.get(normalize(listen.artist)) ?? 0;
      return { listen, weight: weight * (1 + 0.5 * moodSupport + 0.25 * artistSupport) };
    })
    .sort((a, b) => b.weight - a.weight);
  return { seeds: diverseSeeds(ranked), weights };
}

/** A distant match to a single seed needs additional evidence from the listener. */
export function discoveryScore(item: Fused, artistAffinity: number, selected: boolean) {
  if (!selected && !artistAffinity && item.sources === 1 && item.bestRank >= 3) return 0;
  return item.score * (1 + artistAffinity + Number(selected));
}

export const recentEngagement = (listen: Listen, now: Date) =>
  engagement(listen) *
  (listen.lastPlayedAt ? 0.5 ** (daysSince(listen.lastPlayedAt, now) / RECENCY_HALF_LIFE_DAYS) : 1);

/** How much this listener's recent listening leans on each artist, the top one being 1. */
export const artistWeights = (listens: Listen[], now: Date): Map<string, number> => {
  const weights = new Map<string, number>();
  for (const listen of listens) {
    if (isMostlySkipped(listen)) continue;
    const artist = normalize(listen.artist);
    if (!artist) continue;
    const weight = recentEngagement(listen, now);
    weights.set(artist, (weights.get(artist) ?? 0) + weight);
  }
  const top = Math.max(...weights.values(), 0);
  if (top > 0) for (const [artist, weight] of weights) weights.set(artist, weight / top);
  return weights;
};

/** The songs that best describe current taste: liked, recent, and from different artists. */
export const pickSeeds = (listens: Listen[], now: Date): Seed[] => {
  const ranked = listens
    .filter((listen) => !isMostlySkipped(listen))
    .map((listen) => ({
      listen,
      weight: recentEngagement(listen, now),
    }))
    .sort((a, b) => b.weight - a.weight);

  return diverseSeeds(ranked);
};

function diverseSeeds(ranked: { listen: Listen; weight: number }[]): Seed[] {
  const perArtist = new Map<string, number>();
  const seeds: Seed[] = [];
  for (const { listen, weight } of ranked) {
    if (seeds.length >= MAX_SEEDS) break;
    const artist = normalize(listen.artist);
    const count = perArtist.get(artist) ?? 0;
    if (count >= MAX_SEEDS_PER_ARTIST) continue;
    perArtist.set(artist, count + 1);
    seeds.push({ songId: listen.songId, weight });
  }

  const top = seeds[0]?.weight ?? 0;
  return top > 0 ? seeds.map((seed) => ({ ...seed, weight: seed.weight / top })) : [];
}

/**
 * Joins each seed's related songs into one ranking of songs the listener hasn't played.
 * A song gains from every seed it is related to, more from stronger seeds and higher ranks.
 */
export const fuseRelated = (
  seeds: Seed[],
  relatedBySeed: Map<string, string[]>,
  heard: Set<string>
): Fused[] => {
  const fused = new Map<string, Fused & { best: number }>();
  for (const seed of seeds) {
    const related = [...new Set(relatedBySeed.get(seed.songId) ?? [])].slice(0, RELATED_PER_SEED);
    related.forEach((songId, rank) => {
      if (heard.has(songId)) return;
      const share = seed.weight / (RANK_SMOOTHING + rank);
      const entry = fused.get(songId);
      if (!entry) {
        fused.set(songId, {
          songId,
          score: share,
          seedId: seed.songId,
          best: share,
          sources: 1,
          bestRank: rank,
        });
        return;
      }
      entry.score += share;
      entry.sources++;
      entry.bestRank = Math.min(entry.bestRank, rank);
      if (share > entry.best) Object.assign(entry, { best: share, seedId: seed.songId });
    });
  }
  return [...fused.values()]
    .map(({ songId, score, seedId, sources, bestRank }) => ({
      songId,
      score,
      seedId,
      sources,
      bestRank,
    }))
    .sort((a, b) => b.score - a.score);
};

/** Well-liked songs the listener hasn't played for a while, best first. */
export const pickFavourites = (
  listens: Listen[],
  now: Date
): Array<{ songId: string; score: number }> =>
  listens
    .filter(
      (listen) =>
        listen.playedCount >= FAVOURITE_MIN_PLAYS &&
        !isMostlySkipped(listen) &&
        daysSince(listen.lastPlayedAt, now) >= FAVOURITE_REST_DAYS
    )
    .map((listen) => ({ songId: listen.songId, score: engagement(listen) }))
    .sort((a, b) => b.score - a.score);

/** Drops other versions of a song already heard or already in the list. */
export const dropKnownTitles = <T extends { name: string }>(
  songs: T[],
  heardNames: Iterable<string>
): T[] => {
  const seen = new Set<string>();
  for (const name of heardNames) seen.add(cleanTitle(name));
  return songs.filter((song) => {
    const title = cleanTitle(song.name);
    if (!title || seen.has(title)) return false;
    seen.add(title);
    return true;
  });
};

export const toUnitScores = <T extends { score: number }>(items: T[]): T[] => {
  const top = Math.max(...items.map((item) => item.score), 0);
  return top > 0 ? items.map((item) => ({ ...item, score: item.score / top })) : items;
};

// FNV-1a: a stable number in [0, 1) for a string.
const unitHash = (text: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 0x100000000;
};

/**
 * The list for one listener on one day. The draw depends only on `drawKey`, so the list stays
 * the same all day and changes the next, with stronger songs showing up more often.
 */
export const pickForDay = <T>(pool: Pick<T>[], limit: number, drawKey: string): Pick<T>[] => {
  const drawn = pool
    .map((pick) => ({
      pick,
      value:
        pick.score * (1 - DAILY_SPREAD / 2 + DAILY_SPREAD * unitHash(`${drawKey}:${pick.songId}`)),
    }))
    .sort((a, b) => b.value - a.value)
    .map(({ pick }) => pick);

  const perArtist = new Map<string, number>();
  const chosen = new Set<string>();
  const perSource = new Map<string, number>();
  const fresh: Pick<T>[] = [];
  const favourites: Pick<T>[] = [];
  function take(kind: Pick['kind'], count: number, sourceLimit = Infinity) {
    const target = kind === 'new' ? fresh : favourites;
    for (const pick of drawn) {
      if (target.length >= count) break;
      if (pick.kind !== kind || chosen.has(pick.songId)) continue;
      const artist = normalize(pick.artist);
      const used = perArtist.get(artist) ?? 0;
      if (used >= MAX_PER_ARTIST) continue;
      const source = pick.source ?? pick.songId;
      const fromSource = perSource.get(source) ?? 0;
      if (fromSource >= sourceLimit || (fromSource >= 2 && fresh.length < 5)) continue;
      perArtist.set(artist, used + 1);
      perSource.set(source, fromSource + 1);
      chosen.add(pick.songId);
      target.push(pick);
    }
  }

  take('favourite', Math.floor(limit * FAVOURITE_SHARE));
  // The phone shows the first five. Give distinct sources the first pass, then allow
  // a second result from each before relaxing the cap further down a longer queue.
  for (const cap of [1, 2, Infinity]) take('new', limit - favourites.length, cap);
  take('favourite', limit - fresh.length);

  // New songs lead; a favourite follows every third one.
  const result: Pick<T>[] = [];
  const queue = [...favourites];
  fresh.forEach((pick, index) => {
    result.push(pick);
    if (index % 3 === 2 && queue.length > 0) result.push(queue.shift()!);
  });
  return [...result, ...queue].slice(0, limit);
};
