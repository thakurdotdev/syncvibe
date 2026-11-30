/*
 * How good a stream your own player asks for. Songs come in 320, 160, 96 and 48 kbps (and 12,
 * too poor to use). Always taking 320 made a weak connection stop to buffer every few seconds.
 * This starts from what the browser knows about the connection, steps down when sound keeps
 * waiting for data, and back up after a few songs that played without waiting.
 *
 * The app does the same in app/utils/streamQuality.ts: change them together.
 */

export const QUALITIES = ['320kbps', '160kbps', '96kbps', '48kbps'];

/** One wait this long steps down at once; the song playing switches too (see PlayerContext). */
export const LONG_WAIT_MS = 4000;
/** Shorter waits count when they're at least this long, and this many in one song step down. */
const WAIT_MS = 1200;
const WAITS_TO_STEP_DOWN = 2;
/** Songs in a row without a wait before trying a better stream again. */
const SMOOTH_SONGS_TO_STEP_UP = 3;

let level = null;
let smoothSongs = 0;
let waitsThisSong = 0;

/** The best level the connection allows, from the browser's own estimate (Chrome, Android). */
const networkFloor = () => {
  const connection = typeof navigator !== 'undefined' ? navigator.connection : null;
  if (!connection) return 0;
  if (connection.saveData) return 2;
  if (connection.effectiveType === 'slow-2g' || connection.effectiveType === '2g') return 3;
  if (connection.effectiveType === '3g') return 2;
  if (connection.downlink > 0 && connection.downlink < 1.5) return 1;
  return 0;
};

const currentLevel = () => {
  level = Math.max(level ?? 0, networkFloor());
  return level;
};

/** The link to stream `song` at the level now, or the nearest one it has. */
export const streamUrlOf = (song) => {
  const links = song?.download_url;
  if (!Array.isArray(links) || links.length === 0) return '';
  const linkAt = (quality) => links.find((entry) => entry.quality === quality)?.link;
  const start = currentLevel();
  // Worse first: on a weak connection a smaller stream beats a better one that won't play.
  for (const quality of [...QUALITIES.slice(start), ...QUALITIES.slice(0, start).reverse()]) {
    const link = linkAt(quality);
    if (link) return link;
  }
  return links.at(-1)?.link || '';
};

/** The level steps down one, if it can. True when it did, so the caller can switch streams. */
export const stepDown = () => {
  const before = currentLevel();
  level = Math.min(before + 1, QUALITIES.length - 1);
  smoothSongs = 0;
  waitsThisSong = 0;
  return level !== before;
};

/** The player waited this long for data before it could go on (loading, a stall, a seek). */
export const noteWait = (ms) => {
  if (ms >= LONG_WAIT_MS) return stepDown();
  if (ms < WAIT_MS) return false;
  waitsThisSong += 1;
  if (waitsThisSong >= WAITS_TO_STEP_DOWN) return stepDown();
  return false;
};

/** A new song starts: the one before counts as smooth if it never had to wait. */
export const noteSongChange = () => {
  smoothSongs = waitsThisSong === 0 ? smoothSongs + 1 : 0;
  waitsThisSong = 0;
  if (smoothSongs >= SMOOTH_SONGS_TO_STEP_UP && (level ?? 0) > networkFloor()) {
    level -= 1;
    smoothSongs = 0;
  }
};
