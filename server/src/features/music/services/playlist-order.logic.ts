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
