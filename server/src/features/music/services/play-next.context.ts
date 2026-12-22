import { cleanTitle, normalize } from './play-next.scoring';
import type { PastListen } from './play-next.personal';

export function consensus(values: string[], minimum = 3) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].find(([, count]) => count >= minimum && count >= values.length * 0.8)?.[0];
}

// A multilingual album or a crossover artist alone cannot establish language.
export function inferLanguage(groups: Record<string, string[]>) {
  const known = (values: string[] = []) =>
    values.map(normalize).filter((x) => x && x !== 'unknown');
  const votes = Object.values(groups)
    .map((group) => consensus(known(group)))
    .filter((x): x is string => !!x);
  if (new Set(votes).size !== 1) return;
  if (votes.length >= 2) return votes[0];
  // An overwhelmingly monolingual editorial pool can corroborate a multilingual
  // artist's dominant language, but cannot override a conflicting album.
  const editor = known(groups.editor),
    artist = known(groups.artist);
  const share = (items: string[]) => items.filter((x) => x === votes[0]).length / items.length;
  if (editor.length >= 20 && share(editor) >= 0.95 && artist.length >= 10 && share(artist) > 0.5)
    return votes[0];
}

type Signal = PastListen & { liked?: boolean; language?: string };
function preference(item: Signal) {
  const plays = Math.max(1, item.playedCount);
  const completion = Math.min(1, Math.max(0, item.completionRate ?? 0) / 100);
  return Math.max(
    -2,
    Math.min(
      2,
      (item.liked ? 1 : 0) +
        completion * Math.log2(1 + Math.max(0, item.playedCount - item.skipCount)) -
        (2 * item.skipCount) / plays
    )
  );
}

// Each candidate gets a local taste estimate, shrunk toward neutral for sparse histories.
export function localTaste(
  id: string,
  language: string,
  neighbors: Map<string, number> | undefined,
  history: Map<string, Signal>
) {
  let sum = 0,
    weight = 2;
  for (const [other, score] of neighbors ?? []) {
    const item = history.get(other);
    if (!item || other === id || normalize(item.language) !== normalize(language) || score <= 0.85)
      continue;
    const w = (score - 0.85) / 0.15;
    sum += preference(item) * w;
    weight += w;
  }
  const direct = history.get(id);
  return (direct ? preference(direct) : 0) + (2 * sum) / weight;
}

// Shared nearest neighbors provide local clusters without assigning fixed genre names.
export function clusterFit(
  seed: Map<string, number> | undefined,
  other: Map<string, number> | undefined,
  a?: number[],
  b?: number[]
) {
  if (!a || !b) return 0;
  let overlap = 0;
  for (const id of other?.keys() ?? []) if (seed?.has(id)) overlap++;
  const distance =
    [0, 1, 2, 3, 4, 7, 8].reduce((total, k) => total + Math.abs(a[k]! - b[k]!), 0) / 7;
  return Math.min(10, overlap * 2) + Math.max(-18, Math.min(8, (0.65 - distance) * 16));
}

export function composition(title: string) {
  const words = cleanTitle(title).split(' ');
  // Keep the work's identity while ignoring arrangement and collaboration annotations.
  const split = words.findIndex((word, i) => i >= 2 && ['x', 'feat', 'ft', 'vs'].includes(word));
  const tokens = split < 0 ? words : words.slice(0, split);
  // Arrangement labels only qualify a theme. Preserve ordinary title words in every language.
  if (
    tokens.length >= 3 &&
    tokens.at(-1) === 'theme' &&
    /^(main|orchestral|piano|instrumental|acoustic)$/.test(tokens.at(-2)!)
  )
    tokens.splice(-2, 1);
  return tokens.length >= 2 ? tokens.join(' ') : cleanTitle(title);
}

export function acousticCopy(title: string, other: string, similarity: number) {
  if (similarity < 0.97) return false;
  const a = new Set(cleanTitle(title).split(' ')),
    b = new Set(cleanTitle(other).split(' '));
  const common = [...a].filter((x) => b.has(x)).length;
  return common >= 2 && common >= Math.min(a.size, b.size) * 0.75;
}

// The index keeps a bounded shortlist per recording, so a close match may
// appear in only one direction.
export function hasAcousticCopy(
  song: Record<string, unknown>,
  queue: Record<string, unknown>[],
  audio: ReadonlyMap<string, { neighbors: ReadonlyMap<string, number> } | undefined>
) {
  const id = String(song.id);
  return queue.some((prev) => {
    const other = String(prev.id);
    return acousticCopy(
      String(song.name ?? song.title ?? ''),
      String(prev.name ?? prev.title ?? ''),
      Math.max(audio.get(id)?.neighbors.get(other) ?? 0, audio.get(other)?.neighbors.get(id) ?? 0)
    );
  });
}
