import { hinglish } from './hinglish.logic';
import { closeSpelling } from '../../assistant/services/spelling.logic';
import { cleanTitle, factsOf } from './lyrics.logic';
import type { LyricLine } from '@/models/music/song-lyrics.model';
import type { Taste } from './taste.logic';

export type SearchSong = Record<string, unknown>;
export type Match = { text: string; before?: string; after?: string; positionMs?: number };
export const SEARCH_WINDOW = 80;
export type Candidate = {
  window?: number;
  song: SearchSong;
  artistNames?: string | null;
  match?: Match;
  externalRank?: number;
};

// A rough Devanagari search key, kept in step with music_words_v1. Preserve other scripts.
const letters = 'अआइईउऊएऐओऔकखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसहािीुूेैोौंँ्';
const roman = 'aaiiuueeookkggnccjjnttddnttddnpfbbmyrlvssshaiiuueeoonn';
export const words = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/([क-ह])(?=[क-ह])/gu, '$1a')
    .replace(/[अ-हािीुूेैोौंँ्]/gu, (c) => (letters.includes(c) ? (roman[letters.indexOf(c)] ?? '') : c))
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

const sound = (s: string) =>
  s
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/([aiu])\1+/g, '$1')
    .replace(/sh/g, 's')
    .replace(/([kgjtdbp])h/g, '$1')
    .replace(/z/g, 'j')
    .replace(/w/g, 'v');
// Query both the stored spelling and the existing index's compact Devanagari key.
export function lyricQueries(query: string) {
  const q = words(query);
  return [...new Set([q, sound(q), words(hinglish(query))])].filter(Boolean);
}
const similar = (a: string, b: string) =>
  a === b ||
  sound(a) === sound(b) ||
  a.replace(/([aeiou])\1+/g, '$1') === b.replace(/([aeiou])\1+/g, '$1') ||
  closeSpelling(a, b);

export function matchLyric(
  query: string,
  lines: LyricLine[] | null,
  plain: string | null
): Match | undefined {
  const wanted = query.split(' ');
  const rows = lines?.length
    ? lines
    : (plain ?? '').split('\n').map((text) => ({ text, t: undefined }));
  const tokens = rows.flatMap(({ text }, row) =>
    Array.from(text.matchAll(/[\p{L}\p{M}\p{N}]+/gu), (m) => {
      const word = words(m[0]);
      return {
        row,
        word,
        roman: /[क-ह]/u.test(m[0]) ? words(hinglish(m[0])) : word,
        start: m.index,
        end: m.index + m[0].length,
      };
    })
  );
  let best: Match | undefined;
  let bestErrors = 2;
  for (let i = 0; i <= tokens.length - wanted.length; i++) {
    let errors = 0;
    for (const [j, word] of wanted.entries()) {
      const { word: actual, roman } = tokens[i + j]!;
      if (
        word === actual ||
        word === roman ||
        sound(word) === sound(roman) ||
        (j === wanted.length - 1 && word.length >= 3 && actual.startsWith(word))
      )
        continue;
      if (
        ++errors >= bestErrors ||
        (!similar(word, actual) && (actual === roman || !similar(word, roman)))
      ) {
        errors = 2;
        break;
      }
    }
    if (errors >= bestErrors) continue;
    const first = tokens[i]!,
      last = tokens[i + wanted.length - 1]!;
    const start = rows[first.row]!,
      end = rows[last.row]!;
    const before = start.text.slice(0, first.start);
    const after = end.text.slice(last.end);
    const text = rows
      .slice(first.row, last.row + 1)
      .map(({ text }, j) =>
        text
          .slice(j === 0 ? first.start : 0, j + first.row === last.row ? last.end : undefined)
          .trim()
      )
      .filter(Boolean)
      .join(' · ');
    best = {
      text: text.slice(0, 160),
      ...(before && { before: before.length > 36 ? '…' + before.slice(-36) : before }),
      ...(after && { after: after.length > 36 ? after.slice(0, 36) + '…' : after }),
      ...(start.t != null && start.t >= 0 ? { positionMs: start.t } : {}),
    };
    bestErrors = errors;
    if (!errors) break;
  }
  return best;
}

function tokenScore(token: string, parts: string[]) {
  if (parts.includes(token)) return 1;
  if (parts.some((p) => p.startsWith(token))) return 0.88;
  return parts.some((p) => similar(token, p)) ? 0.8 : 0;
}

function relevance(
  q: string,
  title: string,
  base: string,
  artists: string[],
  album: string,
  lyric: boolean
) {
  if (title === q) return 120;
  if (base === q) return 115;
  if (title.startsWith(q)) return 105;
  if (lyric) return 96;
  if (artists.includes(q)) return 94;
  if (album === q) return 92;
  if (title.includes(q)) return 90;
  const parts = [title, ...artists, album].join(' ').split(' ');
  const tokens = q.split(' ');
  return (88 * tokens.reduce((sum, t) => sum + tokenScore(t, parts), 0)) / tokens.length;
}

export function rankSearch(query: string, candidates: Candidate[], taste?: Taste) {
  const q = words(query);
  const favourites = new Set(taste?.artists.map((a) => words(a.name)));
  const unique = new Map<string, Candidate>();
  for (const c of candidates) {
    if (!c.song?.id) continue;
    const id = String(c.song.id);
    const prior = unique.get(id);
    unique.set(id, prior ? { ...c, ...prior, match: prior.match ?? c.match } : c);
  }
  const ranked = [...unique.values()]
    .map(({ song, match, externalRank, artistNames, window }) => {
      const facts = factsOf(song);
      const title = words(facts.title),
        base = words(cleanTitle(facts.title));
      const credits = facts.artists.length
        ? facts.artists
        : (artistNames ?? '')
            .split(',')
            .map((a) => a.trim())
            .filter((a) => a && a !== 'Unknown');
      const artists = credits.map(words);
      const album = words(facts.album ?? '');
      const score = relevance(q, title, base, artists, album, Boolean(match));
      const boost =
        (artists.some((a) => favourites.has(a)) ? 4 : 0) +
        (taste?.languages.includes((facts.language ?? '').toLowerCase()) ? 1 : 0);
      return {
        song,
        match,
        window: match || externalRank != null ? 0 : (window ?? 0),
        score: score >= 45 ? score + boost : score,
        externalRank,
        labels: [...credits, cleanTitle(facts.title), facts.album],
      };
    })
    .filter((r) => r.score >= 45 || r.externalRank != null)
    .sort(
      (a, b) =>
        a.window - b.window ||
        b.score - a.score ||
        (a.externalRank ?? Infinity) - (b.externalRank ?? Infinity) ||
        String(a.song.id).localeCompare(String(b.song.id))
    );
  const suggestions = new Map<string, string>();
  for (const { labels } of ranked) {
    for (const label of labels) {
      if (!label) continue;
      const key = words(label);
      if (key !== q && !suggestions.has(key) && (key.startsWith(q) || closeSpelling(q, key)))
        suggestions.set(key, label);
    }
    if (suggestions.size >= 3) break;
  }
  return { ranked, suggestions: [...suggestions.values()].slice(0, 3) };
}
