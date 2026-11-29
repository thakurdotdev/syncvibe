/** More than any playlist holds; a longer list is refused rather than cut. */
export const MAX_REORDER_ITEMS = 2000;

/**
 * The playlist rows (`playlist_songs.id`) in their new order, or null when the list isn't one.
 * Repeats keep their first place.
 */
export const parseItemIds = (raw: unknown): number[] | null => {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_REORDER_ITEMS) return null;
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const value of raw) {
    const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return null;
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
};

/** The most songs a new playlist starts with; a longer list keeps its first ones. */
export const MAX_COPIED_SONGS = 500;
const SONG_ID = /^[\w-]{1,64}$/;

/**
 * The songs a new playlist starts with, as song ids in the order given: a list of ids or of
 * songs (`{ id }`). Repeats keep their first place; anything that isn't a song id is skipped.
 */
export const parseSongIds = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    const named =
      value && typeof value === 'object' ? (value as { id?: unknown }).id : (value as unknown);
    const id = typeof named === 'number' || typeof named === 'string' ? String(named) : '';
    if (!SONG_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length === MAX_COPIED_SONGS) break;
  }
  return ids;
};
