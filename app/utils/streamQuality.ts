import { getNetworkStateAsync, NetworkStateType } from 'expo-network';
import type { Song } from '@/types/song';

/*
 * How good a stream your own player asks for. Songs come in 320, 160, 96 and 48 kbps (and 12,
 * too poor to use). Always taking 320 made a weak connection stop to buffer every few seconds.
 * On mobile data this starts at 160, steps down when sound keeps waiting for data, and back up
 * after a few songs that played without waiting.
 *
 * The web does the same in client/src/lib/streamQuality.js: change them together. Rooms pick
 * their own quality (groupPlaybackStore), timed against the room's clock.
 */

export const QUALITIES = ['320kbps', '160kbps', '96kbps', '48kbps'] as const;

/** One wait this long steps down at once; the song playing switches too (trackPlayerBridge). */
export const LONG_WAIT_MS = 4000;
/** Shorter waits count when they're at least this long, and this many in one song step down. */
const WAIT_MS = 1200;
const WAITS_TO_STEP_DOWN = 2;
/** Songs in a row without a wait before trying a better stream again. */
const SMOOTH_SONGS_TO_STEP_UP = 3;

let level = 0;
let smoothSongs = 0;
let waitsThisSong = 0;

/** Mobile data starts a step down: rarely audible, and half the data to wait for. */
export const readNetworkForQuality = async () => {
  try {
    const state = await getNetworkStateAsync();
    if (state.type === NetworkStateType.CELLULAR && level === 0) level = 1;
  } catch {
    // Unknown: start at the top and let the waits decide.
  }
};

/** The link to stream `song` at the level now, or the nearest one it has. */
export const streamUrlOf = (song: Song): string => {
  const links = song?.download_url;
  if (!Array.isArray(links) || links.length === 0) return '';
  const linkAt = (quality: string) => links.find((entry) => entry.quality === quality)?.link;
  // Worse first: on a weak connection a smaller stream beats a better one that won't play.
  const order = [...QUALITIES.slice(level), ...QUALITIES.slice(0, level).reverse()];
  for (const quality of order) {
    const link = linkAt(quality);
    if (link) return link;
  }
  return links[links.length - 1]?.link || '';
};

/** The level steps down one, if it can. True when it did, so the caller can switch streams. */
export const stepDown = (): boolean => {
  const before = level;
  level = Math.min(level + 1, QUALITIES.length - 1);
  smoothSongs = 0;
  waitsThisSong = 0;
  return level !== before;
};

/** The player waited this long for data before it could go on (loading, a stall, a seek). */
export const noteWait = (ms: number): boolean => {
  if (ms >= LONG_WAIT_MS) return stepDown();
  if (ms < WAIT_MS) return false;
  waitsThisSong += 1;
  return waitsThisSong >= WAITS_TO_STEP_DOWN ? stepDown() : false;
};

/** A new song starts: the one before counts as smooth if it never had to wait. */
export const noteSongChange = () => {
  smoothSongs = waitsThisSong === 0 ? smoothSongs + 1 : 0;
  waitsThisSong = 0;
  if (smoothSongs >= SMOOTH_SONGS_TO_STEP_UP && level > 0) {
    level -= 1;
    smoothSongs = 0;
  }
};
