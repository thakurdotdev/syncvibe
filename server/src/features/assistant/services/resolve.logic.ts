import {
  localSelection,
  readRequest,
  selectionFor,
  type Facets,
  type Selection,
} from './music.logic';

type Suggest = (query: string, correction: boolean) => Promise<Facets | null>;

const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Only allow a near spelling for a failed catalog name. Transliteration crosses alphabets.
function plausible(original: string, proposal: string) {
  const a = normalize(original),
    b = normalize(proposal);
  if (!a || !b) return false;
  if (a === b) return true;
  if (/\p{Script=Devanagari}/u.test(a) && /^[a-z]+$/.test(b)) return true;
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

function repair(filters: Selection, proposal: Facets) {
  if (
    proposal.artists.length !== filters.artists.length ||
    Boolean(proposal.title) !== Boolean(filters.title)
  )
    return null;
  if (filters.title && !plausible(filters.title, proposal.title!)) return null;
  if (filters.artists.some((name, i) => !plausible(name, proposal.artists[i]!))) return null;
  if (
    filters.title === proposal.title &&
    filters.artists.every((name, i) => name === proposal.artists[i])
  )
    return null;
  return { ...filters, artists: proposal.artists, title: proposal.title };
}

export async function resolveMusic<T>(
  text: string,
  select: (filters: Selection, match?: 'exactArtist') => Promise<T[]>,
  suggest?: Suggest
) {
  const request = readRequest(text);
  if (!request) return null;
  const local = localSelection(request);
  if (!local) {
    const facets = await suggest?.(request.query, false);
    if (!facets) return null;
    // A description can imply a mood, but it cannot supply an unmentioned singer or title.
    const query = normalize(request.query);
    if (
      !/\p{Script=Devanagari}/u.test(query) &&
      [...facets.artists, facets.title].some((name) => name && !query.includes(normalize(name)))
    )
      return null;
    if (/\bby\b/i.test(request.query) && !facets.artists.length) return null;
    const filters = selectionFor(request, facets);
    if (!filters) return null;
    return { filters, songs: await select(filters) };
  }
  // A bare name can also occur in compilation titles. Prefer a full artist credit.
  if (local.title && !local.artists.length && local.title === request.query) {
    const artist = selectionFor(request, { artists: [local.title] });
    if (artist) {
      const songs = await select(artist, 'exactArtist');
      if (songs.length) return { filters: artist, songs };
    }
  }
  const songs = await select(local);
  const result = { filters: local, songs };
  if (songs.length || !suggest || (!local.title && !local.artists.length)) return result;
  // An optional spelling repair must never turn a successful empty search into an outage.
  const facets = await suggest(request.query, true).catch(() => null);
  if (!facets) return result;
  const proposal = selectionFor(request, facets);
  const corrected = proposal && repair(local, proposal);
  if (!corrected) return result;
  const matches = await select(corrected);
  return matches.length ? { filters: corrected, songs: matches } : result;
}
