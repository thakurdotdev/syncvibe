/** Shaping the portal's lists and charts. No database here, so it is unit tested. */

/**
 * Merges newest-first lists of events, each fetched with the same `perSource` limit, into one
 * page. When a source filled its limit there may be more before its oldest item, so the page
 * stops there and the next one starts from it.
 */
export const mergeTimeline = <T extends { at: Date }>(
  sources: T[][],
  perSource: number
): { items: T[]; nextBefore: string | null } => {
  const merged = sources.flat().sort((a, b) => b.at.getTime() - a.at.getTime());
  // Items older than the newest "oldest item" of a full source could be missing others.
  const cutoffs = sources
    .filter((list) => list.length >= perSource)
    .map((list) => list[list.length - 1]!.at.getTime());
  if (cutoffs.length === 0) return { items: merged, nextBefore: null };

  const cutoff = Math.max(...cutoffs);
  const items = merged.filter((item) => item.at.getTime() >= cutoff);
  // Items at exactly the cutoff are on this page; the next page asks for anything older.
  return { items, nextBefore: new Date(cutoff).toISOString() };
};

const DAY_MS = 24 * 60 * 60 * 1000;

const dayKey = (value: Date | string) => new Date(value).toISOString().slice(0, 10);

/** One count for each of the last `days` UTC days up to `today`, with 0 for a day with none. */
export const fillDays = (
  rows: { day: Date | string; count: number | string }[],
  days: number,
  today: Date = new Date()
): { day: string; count: number }[] => {
  const counts = new Map(rows.map((row) => [dayKey(row.day), Number(row.count)]));
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Array.from({ length: days }, (_, index) => {
    const day = dayKey(new Date(end - (days - 1 - index) * DAY_MS));
    return { day, count: counts.get(day) ?? 0 };
  });
};
