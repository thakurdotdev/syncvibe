import { closeSpelling } from './spelling.logic';
import { LANGUAGES } from '../../music/services/taste.logic';
import { MOODS } from '../../music/services/moods';
import {
  themeSelection,
  validateSelection,
  normalizeMusicText,
  localSelection,
  readRequest,
  selectionFor,
  type Selection,
} from './music.logic';
import { POPULAR_ARTISTS } from '../../music/services/popular-artists';
import { moodHints, privateRequest } from './privacy.logic';

type CatalogSearch = (
  hints: string[],
  search: (mood: string) => Promise<boolean>,
  artistCount: number
) => Promise<string | null>;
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

const shortNames = new Map([
  ['hari haran', 'Hariharan'],
  ['हरिहरन', 'Hariharan'],
  ['हरीहरन', 'Hariharan'],
  ['arijit', 'Arijit Singh'],
  ['arman', 'Armaan Malik'],
  ['armaan', 'Armaan Malik'],
  ['arman malik', 'Armaan Malik'],
]);
const aliases = new Map([
  ...shortNames,
  ['अरिजित सिंह', 'Arijit Singh'],
  ['अरिजीत सिंह', 'Arijit Singh'],
  ['hariharan', 'Hariharan'],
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

  return closeSpelling(a, b);
}

export function artistName(name: string) {
  const alias = aliases.get(name.toLowerCase());
  if (alias) return alias;
  const matches = POPULAR_ARTISTS.filter((artist) => plausible(name, artist.name));
  return matches.length === 1 ? matches[0]!.name : name;
}

const publicArtists = new Map([
  ...POPULAR_ARTISTS.map(({ name }) => [name.toLowerCase(), name] as const),
  ...aliases,
]);

// Recognize public credits anywhere in free-form descriptions, without forwarding names.
function mentionedArtists(text: string) {
  const words = ' ' + text.toLowerCase().replace(/[, &]+/g, ' ') + ' ';
  const names = new Set<string>();
  for (const [key, name] of publicArtists) {
    if (words.includes(' ' + key + ' ')) names.add(name);
  }
  return [...names];
}

// Only rewrite possessives for known artists. A title can itself contain "ki".
export function normalizeArtistFirst(request: NonNullable<ReturnType<typeof readRequest>>) {
  const match = request.query.match(/^(.+?) (?:ki|ka) (.+)$/i);
  if (!match || /\b(songs|music|tracks|gaane|gane)\b/i.test(request.query)) return;
  const artist = publicArtists.get(match[1]!.toLowerCase());
  if (artist) request.query = match[2] + ' by ' + artist;
}

// “Play X songs” can name a soundtrack. Never reinterpret an explicit singer or relax other filters.
export async function tryAlbum<T>(
  text: string,
  filters: Selection,
  select: (filters: Selection) => Promise<T[]>
) {
  const name = text.trim().match(/^(?:please )?play (.+?) (?:songs|tracks)[.!?।]*$/i)?.[1];
  if (
    !name ||
    filters.artists.length !== 1 ||
    filters.artists[0]?.toLowerCase() !== name.toLowerCase() ||
    filters.album ||
    filters.title ||
    filters.personal ||
    filters.playlist ||
    /\b(?:by|from|singer|artist|and|or|not|without)\b/i.test(name)
  )
    return;
  const album = { ...filters, artists: [], album: name };
  const songs = await select(album);
  if (songs.length) return { filters: album, songs };
}

const leadingLanguage = new RegExp('^(' + LANGUAGES.join('|') + ') ', 'i');
const inLanguage = new RegExp(' in (' + LANGUAGES.join('|') + ')(?= by | from |$)', 'i');

// A short standalone name is only a candidate. The catalog must confirm it before playback.
// Keep references, commands and compound requests with the conversational planner.
export function trackRequest(text: string) {
  if (text.length > 300 || privateRequest(text)) return null;
  if (text.trim().endsWith('?')) return null;
  const clean = normalizeMusicText(text);
  const query = clean
    .replace(/^(?:(?:please|can you|could you) )*(?:play(?: me)?|put on|listen to) /i, '')
    .replace(/ please$/i, '')
    .replace(/ (?:bajao|chalao|laga do|chala do|बजाओ|चलाओ|लगा दो|चला दो)$/iu, '')
    .replace(/^(?:the )?(?:song|track) (?:called |named )?/i, '');
  if (
    !/^[\p{L}\p{M}\p{N} '’.-]+$/u.test(query) ||
    query.split(' ').length > 16 ||
    /\b(?:songs?|tracks?|gaana|gana|gaane|gane|music|mix|playlist|queue|shuffle|liked|favourites?|favorites?|room|timer|minutes?|seconds?|volume|device)\b/iu.test(
      query
    ) ||
    /\b(?:play|recommend|suggest|find|search|preview|show|invite|share|send|save|create|make|delete|remove|add|move|transfer|stop|pause|resume|skip|next|previous|cancel|replay|repeat|instead|except|unless|without|not|never|don['’]?t|mat|nahi|then|please)\b|मत|नहीं|भेज/iu.test(
      query
    ) ||
    /^(?:if|no|what|which|who|how|why|when|where|something|kuch|isko|thoda|this|that|these|those|them|it|my|again|yes|ok|start|set|read|tell|call|open)\b/i.test(
      query
    ) ||
    /\b(?:on (?:my |this |the )?(?:phone|laptop|computer|tv)|sleep after|set a|by .+ (?:and|aur|or) )/i.test(
      query
    )
  )
    return null;
  // Only peel qualifiers off named tracks. Leave language-only and mood requests to the planner.
  const suffix = query.match(inLanguage);
  const named = suffix ? query.replace(inLanguage, '') : query;
  const source = named.match(/^(.+?) from (?:(?:the )?(?:movie|film|album|soundtrack) )?(.+)$/i);
  const credit = named.match(/^(.+?) by (.+)$/i);
  const possessive = named.match(/^(.+?) (?:ka|ki|wala|वाला|का|की) (.+)$/iu);
  let title = named,
    album: string | undefined,
    artist: string | undefined;
  if (source) {
    const before = source[1]!.split(/ by /i);
    const after = source[2]!.split(/ by /i);
    if (before.length + after.length > 3) return null;
    title = before[0]!;
    album = after[0];
    artist = before[1] ?? after[1];
  } else if (credit) {
    title = credit[1]!;
    artist = credit[2];
  } else if (possessive) {
    artist = publicArtists.get(possessive[1]!.toLowerCase());
    // A possessive can be part of the title itself. Only "wala" or a known credit is decisive.
    if (artist || / (?:wala|वाला) /iu.test(query)) {
      title = possessive[2]!;
      if (!artist) album = possessive[1];
    }
  }
  const prefix = title.match(leadingLanguage);
  if (prefix && suffix && prefix[1]!.toLowerCase() !== suffix[1]!.toLowerCase()) return null;
  const language = (prefix ?? suffix)?.[1]?.toLowerCase();
  if (prefix) title = title.slice(prefix[0].length);
  if (language && /^(?:mein|me|में|only|please)$/iu.test(title)) return null;
  if (
    /\b(?:from|by|album|movie|soundtrack|film)\b/i.test(title) ||
    /^(?:a|the|some|song|track|gaana|gana)$/i.test(title)
  )
    return null;
  const bare = clean === query && !album && !artist;
  if (
    !album &&
    !artist &&
    (publicArtists.has(title.toLowerCase()) ||
      (title.split(' ').length === 1 && knownMood(moodHints(title))) ||
      readRequest('play ' + title)?.language)
  )
    return null;
  const filters = validateSelection({
    title,
    language,
    album,
    artists: artist ? [artistName(artist)] : [],
    limit: 1,
  });
  if (!filters) return null;
  const albumHint =
    possessive && !artist && !album
      ? validateSelection({
          title: possessive[2],
          album: possessive[1]!.replace(leadingLanguage, ''),
          language,
          artists: [],
          limit: 1,
        })
      : null;
  return { filters, bare, albumHint };
}

export type MusicMatch = 'exactArtist' | 'exactTitle' | 'namedTrack';
export class AmbiguousTrack extends Error {}

export async function resolveTrack<T>(
  track: NonNullable<ReturnType<typeof trackRequest>>,
  select: (filters: Selection, match?: MusicMatch) => Promise<T[]>
) {
  const { filters, bare, albumHint } = track;
  const matches = await select(filters, bare ? 'exactTitle' : 'namedTrack');
  if (!matches.length && albumHint)
    return { filters: albumHint, songs: (await select(albumHint, 'namedTrack')).slice(0, 1) };
  return { filters, songs: matches.slice(0, 1) };
}

export async function resolveMusic<T>(
  text: string,
  select: (filters: Selection, match?: MusicMatch, hints?: string[]) => Promise<T[]>,
  searchWithAI?: CatalogSearch
) {
  if (text.length > 300 || privateRequest(text)) return null;
  const track = trackRequest(text);
  if (
    track &&
    (track.bare ||
      track.filters.language ||
      track.filters.album ||
      track.albumHint ||
      !readRequest(text))
  )
    return resolveTrack(track, select);
  const themed = themeSelection(text);
  if (themed) {
    const filters = { ...themed, artists: themed.artists.map(artistName) };
    const songs = await select(filters, filters.artists.length ? 'exactArtist' : undefined);
    return { filters, songs };
  }
  const request = readRequest(text);
  if (!request) return null;
  normalizeArtistFirst(request);
  // Descriptions like "mellow night drive music by ..." look like artist names
  // to a literal search. Keep the credits local and route the context separately.
  const by = request.query.match(/\bby (.+?)(?= for |$)/i);
  const description = by ? request.query.replace(by[0], '') : request.query;
  const descriptors = moodHints(description);
  const mentioned = !by && descriptors.length ? mentionedArtists(description) : [];
  const descriptive =
    !request.mood &&
    ((/\b(?:songs|tracks|music)\b/i.test(description) && descriptors.length >= (by ? 1 : 2)) ||
      (mentioned.length > 0 && descriptors.length >= 2));
  let local = descriptive ? null : localSelection(request);
  if (local?.artists.length)
    local = {
      ...local,
      artists: local.artists.map((name) => shortNames.get(name.toLowerCase()) ?? name),
    };
  let context: string[] = [];
  if (!local) {
    const occasion = description.match(/^(.+?) for (.+)$/i);
    const prefix = !by && occasion ? localSelection({ ...request, query: occasion[1]! }) : null;
    const hints = moodHints(prefix?.artists.length ? occasion![2]! : description);
    if (!hints.length || (!by && /\bby\b/i.test(request.query))) return null;
    context = hints;
    const credits = by ? by[1]!.split(/\s+(?:and|aur|&)\s+|,\s*/i) : prefix?.artists;
    const artists = credits?.length ? credits.map(artistName) : mentioned;
    if (artists.length > 4) return null;
    const results = new Map<string, { filters: Selection; songs: T[] }>();
    const search = async (mood: string) => {
      const filters = selectionFor(request, { artists, mood });
      if (!filters) return false;
      const songs = await select(filters, undefined, hints);
      results.set(mood, { filters, songs });
      return songs.length > 0;
    };
    const mood =
      request.mood ?? knownMood(hints) ?? (await searchWithAI?.(hints, search, artists.length));
    if (!mood) return null;
    const found = results.get(mood);
    if (found) return found;
    local = selectionFor(request, { artists, mood });
    if (!local) return null;
  }
  if (local.title && !local.artists.length && local.title === request.query) {
    const knownArtist = publicArtists.get(local.title.toLowerCase());
    // A title can also appear in a different song's credits. Only a known
    // artist should take precedence over a matching track.
    if (!knownArtist) {
      const songs = await select(local, track ? 'namedTrack' : undefined);
      if (songs.length) return { filters: local, songs };
    }
    const artist = selectionFor(request, { artists: [knownArtist ?? local.title] });
    if (artist) {
      const songs = await select(artist, 'exactArtist');
      if (songs.length) return { filters: artist, songs };
    }
    if (!knownArtist) return { filters: local, songs: [] };
  }
  const songs = await select(local, undefined, context);
  if (!songs.length && local.artists.length) {
    const album = await tryAlbum(text, local, select);
    if (album) return album;
    const artists = local.artists.map(artistName);
    if (artists.some((name, i) => normalize(name) !== normalize(local.artists[i]!))) {
      const filters = { ...local, artists };
      const matches = await select(filters);
      if (matches.length) return { filters, songs: matches };
    }
  }
  return { filters: local, songs };
}
