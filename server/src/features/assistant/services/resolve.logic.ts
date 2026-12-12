import { MOODS } from '../../music/services/moods';
import { localSelection, readRequest, selectionFor, type Selection } from './music.logic';
import { POPULAR_ARTISTS } from '../../music/services/popular-artists';
import { moodHints, privateRequest } from './privacy.logic';

type Suggest = (hints: string[]) => Promise<string | null>;
// Match whole keywords so a short pattern such as "rap" cannot match unrelated words.
const localMoods = MOODS.map(({ key, pattern }) => ({
  key,
  pattern: new RegExp('^' + pattern + '$'),
}));

function knownMood(hints: string[]) {
  const matches = localMoods.filter(({ pattern }) =>
    hints.some((word) => pattern.test(word === 'rainy' ? 'rain' : word))
  );
  return matches.length === 1 ? matches[0]!.key : undefined;
}

const aliases = new Map([
  ['अरिजीत सिंह', 'Arijit Singh'],
  ['अरिजित सिंह', 'Arijit Singh'],
  ['जगजीत सिंह', 'Jagjit Singh'],
  ['श्रेया घोषाल', 'Shreya Ghoshal'],
  ['सोनू निगम', 'Sonu Nigam'],
  ['आतिफ असलम', 'Atif Aslam'],
  ['किशोर कुमार', 'Kishore Kumar'],
  ['लता मंगेशकर', 'Lata Mangeshkar'],
  ['प्रितम', 'Pritam'],
  ['प्रीतम', 'Pritam'],
  ['बादशाह', 'Badshah'],
]);

const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Correct only a unique near match to a known public artist.
function plausible(original: string, proposal: string) {
  const a = normalize(original),
    b = normalize(proposal);
  if (!a || !b) return false;
  if (a === b) return true;

  const maxChanges = Math.min(2, Math.floor(a.length / 4));
  if (!maxChanges || Math.abs(a.length - b.length) > maxChanges) return false;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      row[j] = Math.min(row[j - 1]! + 1, above + 1, diagonal + Number(a[i - 1] !== b[j - 1]));
      diagonal = above;
    }
  }
  return row[b.length]! <= maxChanges;
}

function artistName(name: string) {
  const alias = aliases.get(name);
  if (alias) return alias;
  const matches = POPULAR_ARTISTS.filter((artist) => plausible(name, artist.name));
  return matches.length === 1 ? matches[0]!.name : name;
}

export async function resolveMusic<T>(
  text: string,
  select: (filters: Selection, match?: 'exactArtist') => Promise<T[]>,
  suggest?: Suggest
) {
  if (text.length > 300 || privateRequest(text)) return null;
  const request = readRequest(text);
  if (!request) return null;
  let local = localSelection(request);
  if (!local) {
    // Remove named artists before reducing the description to public keywords.
    const by = request.query.match(/\bby (.+?)(?= for |$)/i);
    const description = by ? request.query.replace(by[0], '') : request.query;
    const occasion = description.match(/^(.+?) for (.+)$/i);
    const prefix = occasion && localSelection({ ...request, query: occasion[1]! });
    const hints = moodHints(prefix?.artists.length ? occasion![2]! : description);
    if (!hints.length || (!by && /\bby\b/i.test(request.query))) return null;
    const mood = request.mood ?? knownMood(hints) ?? (await suggest?.(hints));
    if (!mood) return null;
    const artists = by ? by[1]!.split(/\s+(?:and|aur|&)\s+|,\s*/i) : (prefix?.artists ?? []);
    local = selectionFor(request, { artists, mood });
    if (!local) return null;
  }
  if (local.title && !local.artists.length && local.title === request.query) {
    const artist = selectionFor(request, { artists: [aliases.get(local.title) ?? local.title] });
    if (artist) {
      const songs = await select(artist, 'exactArtist');
      if (songs.length) return { filters: artist, songs };
    }
  }
  const songs = await select(local);
  if (!songs.length && local.artists.length) {
    const artists = local.artists.map(artistName);
    if (artists.some((name, i) => normalize(name) !== normalize(local.artists[i]!))) {
      const filters = { ...local, artists };
      const matches = await select(filters);
      if (matches.length) return { filters, songs: matches };
    }
  }
  return { filters: local, songs };
}
