import { closeSpelling } from './spelling.logic';
import { cleanTitle } from '../../music/services/play-next.scoring';

export const words = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

// Catalog releases use both honorifics and alternate transliterations.
export const titleWords = (value: string) =>
  words(value).replace(/^(?:shri |shree |sri )?hanuman chalish?a$/u, 'hanuman chalisa');

// Trigram similarity is useful for discovery but too forgiving for autoplay.
// Accept one spelling edit in a longer phrase only if the other words agree.
function near(a: string, b: string) {
  if (a.length < 7 || b.length < 7 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0])
    return false;
  const left = a.split(' '),
    right = b.split(' ');
  if (left.length !== right.length) return false;
  const changed = left.filter((word, i) => word !== right[i]);
  if (changed.length !== 1 || changed[0]!.length < 3) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  return a.slice(i + Number(a.length >= b.length)) === b.slice(i + Number(b.length >= a.length));
}

export function rankTitles<T>(
  query: string,
  songs: T[],
  nameOf: (song: T) => string,
  includeAmbiguous = false
) {
  const wanted = titleWords(query);
  if (!wanted) return [];
  const nearMatches = new Set<string>();
  const ranked = songs.flatMap((song) => {
    const name = nameOf(song);
    const full = titleWords(name);
    const base = titleWords(cleanTitle(name));
    if (full === wanted) return [{ song, rank: 0 }];
    if (base === wanted) return [{ song, rank: 1 }];
    if (!near(wanted, base)) {
      // Wider spellings need corroboration from speech or the ranker. They never
      // qualify for the offline fallback on edit distance alone.
      if (
        includeAmbiguous &&
        ((wanted.length >= 8 && wanted[0] === base[0] && closeSpelling(wanted, base)) ||
          (wanted.length >= 6 && wanted.replace(/\bph/g, 'f') === base.replace(/\bph/g, 'f')))
      )
        return [{ song, rank: 4 }];
      return [];
    }
    nearMatches.add(base);
    return [{ song, rank: full === base ? 2 : 3 }];
  });
  return ranked
    .filter((item) => includeAmbiguous || item.rank < 2 || nearMatches.size === 1)
    .sort((a, b) => a.rank - b.rank);
}
