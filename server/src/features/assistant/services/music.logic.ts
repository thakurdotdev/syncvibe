import { exactTheme, isTheme, themesOf, type Theme } from '../../music/services/themes.logic';
import { LANGUAGES } from '../../music/services/taste.logic';
import { numberOf, takeCount } from './quantity.logic';
import { moodByKey } from '../../music/services/moods';

export interface Selection {
  artists: string[];
  themes?: Theme[];
  excludeThemes?: Theme[];
  title?: string;
  album?: string;
  likedOnly?: boolean;
  mood?: string;
  language?: string;
  limit: number;
  excludeRecentDays?: number;
  playlist?: string;
  personal?: boolean;
  mostPlayed?: boolean;
}

function validText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 80 &&
    !/[%_\\]/.test(value)
  );
}

export function validateSelection(input: unknown): Selection | null {
  if (!input || typeof input !== 'object') return null;
  const value = input as Record<string, unknown>;
  const {
    artists = [],
    themes,
    excludeThemes,
    title,
    album,
    likedOnly,
    mood,
    language,
    limit = 20,
    excludeRecentDays,
    playlist,
    personal,
    mostPlayed,
  } = value;
  if (!Array.isArray(artists) || artists.length > 4 || !artists.every(validText)) return null;
  if (
    themes !== undefined &&
    (!Array.isArray(themes) ||
      !themes.length ||
      themes.length > 4 ||
      !themes.every(isTheme) ||
      title)
  )
    return null;
  if (
    excludeThemes !== undefined &&
    (!Array.isArray(excludeThemes) ||
      !excludeThemes.length ||
      excludeThemes.length > 4 ||
      !excludeThemes.every(isTheme) ||
      !themes ||
      excludeThemes.some((k) => themes.includes(k)))
  )
    return null;
  if (album !== undefined && !validText(album)) return null;
  if (likedOnly !== undefined && typeof likedOnly !== 'boolean') return null;
  if (title !== undefined && !validText(title)) return null;
  if (
    language !== undefined &&
    (!validText(language) || !LANGUAGES.some((l) => l === language.toLowerCase()))
  )
    return null;
  if (playlist !== undefined && !validText(playlist)) return null;
  if (mood !== undefined && (!validText(mood) || !moodByKey(mood))) return null;
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 50) return null;
  if (
    excludeRecentDays !== undefined &&
    (typeof excludeRecentDays !== 'number' ||
      !Number.isInteger(excludeRecentDays) ||
      excludeRecentDays < 1 ||
      excludeRecentDays > 365)
  )
    return null;
  if (personal !== undefined && typeof personal !== 'boolean') return null;
  const filtered = Boolean(
    artists.length || title || album || likedOnly || mood || language || excludeRecentDays || themes
  );
  if (mostPlayed !== undefined && typeof mostPlayed !== 'boolean') return null;
  if (personal || mostPlayed ? filtered : !filtered) return null;
  return {
    artists: artists.map((a) => a.trim()),
    ...(themes && { themes: [...new Set<Theme>(themes)] }),
    ...(excludeThemes && { excludeThemes: [...new Set<Theme>(excludeThemes)] }),
    title,
    album,
    likedOnly,
    mood,
    language: language?.toLowerCase(),
    limit,
    excludeRecentDays,
    playlist,
    personal: mostPlayed ? undefined : personal,
    ...(mostPlayed && { mostPlayed }),
  };
}

export type Facets = Pick<Selection, 'artists' | 'title' | 'language' | 'mood'>;
export interface RequestDetails {
  query: string;
  count?: number;
  playlist?: string;
  excludeRecentDays?: number;
  mood?: string;
  language?: string;
  personal?: boolean;
}

const languagePattern = new RegExp('\\b(' + LANGUAGES.join('|') + ')\\b', 'i');
const moodPattern = /\b(romantic|sad|party|chill|workout|retro|hiphop|devotional)\b/i;
const collection = /\b(songs|tracks|music|gaane|gane|tunes)\b/i;
const splitArtists = (names: string) => names.split(/\s+(?:and|aur|&)\s+|,\s*/i).filter(Boolean);

const hindiWords: Record<string, string> = {
  भक्ति: 'bhakti',
  भजन: 'bhajan',
  हनुमान: 'Hanuman',
  चालीसा: 'Chalisa',
  श्री: 'Shri',
  का: 'ka',
  गाना: 'gaana',
  के: 'ke',
  की: 'ki',
  और: 'aur',
  गाने: 'gaane',
  गीत: 'gaane',
  रोमांटिक: 'romantic',
  रोमांटिक़: 'romantic',
  हिंदी: 'hindi',
  हिन्दी: 'hindi',
  पंजाबी: 'punjabi',
  सैड: 'sad',
  पार्टी: 'party',
};

export function normalizeMusicText(text: string) {
  return text
    .normalize('NFKC')
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[’]/g, "'")
    .trim()
    .replace(/[.!?।]+$/, '')
    .split(/\s+/)
    .map((word) => (Object.hasOwn(hindiWords, word) ? hindiWords[word] : word))
    .join(' ');
}

// Interpret actions and hard constraints before any provider call. Playlist names and history windows stay local.
export function readRequest(command: string, planning = false): RequestDetails | null {
  let text = normalizeMusicText(command)
    .replace(/^(?:please |can you |could you )+/i, '')
    .replace(/ please$/i, '');
  if (
    !text ||
    /\b(send|message|share|bhejo|delete|remove|except|without|avoid|excluding|similar)\b|मैसेज|भेज/i.test(
      text
    )
  )
    return null;
  let playlist: string | undefined;
  if (/^(?:create|make) (?:a )?playlist /i.test(text)) {
    text = text
      .replace(/^(?:create|make) (?:a )?playlist /i, '')
      .replace(/ and play (?:it|the playlist)$/i, '');
    const named = text.match(/^(?:named|called) (.+?)(?: (?:of|with|for) (.+))?$/i);
    if (named) {
      playlist = named[1];
      if (!validText(playlist)) return null;
      if (!named[2]) return { query: '', playlist, personal: true };
      text = named[2];
    } else if (/^(of|with|for) /i.test(text)) {
      playlist = 'My mix';
      text = text.replace(/^(of|with|for) /i, '');
    } else return null;
  } else {
    const prefix = /^(?:play(?: me)?|put on|recommend|suggest|find|queue|listen to) /i;
    const suffix = / (?:chalao|bajao|बजाओ|चलाओ)$/i;
    if (!prefix.test(text) && !suffix.test(text) && !collection.test(text)) return null;
    text = text.replace(prefix, '').replace(suffix, '');
  }
  if (/^(?:something based on my taste|my recommendations|something for me)$/i.test(text))
    return { query: '', playlist, personal: true };
  const recent = text.match(
    / (?:that )?i (?:haven't|have not) (?:heard|played|listened to) in the last ([\w -]+?) days$/i
  );
  let excludeRecentDays: number | undefined;
  if (recent) {
    excludeRecentDays = numberOf(recent[1]!);
    if (!excludeRecentDays || excludeRecentDays > 365) return null;
    text = text.slice(0, recent.index);
  }
  if (/\b(?:not|recently|last|excluding|but|instead of|don't|never)\b/i.test(text)) return null;
  if (!planning && /\bfrom the\b/i.test(text)) return null;
  text = text
    .replace(/^some /i, '')
    .replace(/\b(songs|tracks|music) of /i, '$1 by ')
    .replace(/\bsung by\b/i, 'by')
    .replace(/\bhip hop\b/i, 'hiphop');
  // Only canonicalize genre words in a collection or on their own. Keep named
  // recordings and albums such as "Bhakti Sagar" intact.
  if (/^(bhakti|bhajans?)$/i.test(text)) text = 'devotional';
  else if (collection.test(text))
    text = text.replace(
      /\b(bhakti|bhajans?)\b(?= (?:ke |ki )?(?:gaane|gane|songs|tracks|music)\b)/i,
      'devotional'
    );
  // A singular request can name either a title or a singer. Keep both lookup paths.
  const subject = text
    .replace(/^(?:(?:a|the|one) )?(?:song|track|gaana|gana)(?: called| named)?(?: |$)/i, '')
    .replace(/(?: (?:ka|ke|ki))? (?:song|track|gaana|gana)$/i, '');
  const single = subject !== text;
  if (single) {
    if (!subject)
      return excludeRecentDays ? null : { query: '', count: 1, playlist, personal: true };
    text = subject.replace(/^by /i, 'songs by ');
  }
  const { text: query, count } = collection.test(text)
    ? takeCount(text)
    : { text, count: undefined };
  if (!query || (count !== undefined && (count < 1 || count > 50))) return null;
  if (!excludeRecentDays && /^(?:songs|tracks|music|gaane|gane|tunes)$/i.test(query))
    return { query: '', count, playlist, personal: true };
  if (
    collection.test(query) &&
    (takeCount(query).count !== undefined ||
      /\bor\b/i.test(query) ||
      (!planning && /\bfrom\b/i.test(query)))
  )
    return null;
  if (
    [moodPattern, languagePattern].some(
      (pattern) => (query.match(new RegExp(pattern, 'gi'))?.length ?? 0) > 1
    )
  )
    return null;
  const mood = query.match(moodPattern)?.[1]?.toLowerCase();
  const language = query.match(languagePattern)?.[1]?.toLowerCase();
  return {
    query,
    count: count ?? (single ? 1 : undefined),
    playlist,
    excludeRecentDays,
    mood,
    language,
  };
}

export function selectionFor(request: RequestDetails, facets: Facets) {
  return validateSelection({
    artists: facets.artists,
    title: facets.title,
    mood: request.mood ?? facets.mood,
    language: request.language ?? facets.language,
    playlist: request.playlist,
    personal: request.personal,
    excludeRecentDays: request.excludeRecentDays,
    limit: request.count ?? (facets.title ? 1 : 20),
  });
}

export function localSelection(request: RequestDetails) {
  const { query, mood, language, personal } = request;
  if (personal) return selectionFor(request, { artists: [] });
  if (/\b(?:songs|tracks|music) by .+ for .+/i.test(query)) return null;
  if (
    /^(?:something |sounds like |in the mood |reminds me )/i.test(query) ||
    (collection.test(query) && /\b(?:vibes?|feeling|perfect for|gym|rainy|relaxing)\b/i.test(query))
  )
    return null;
  const track = query.match(/^(.+?) by (.+)$/i);
  if (track && !collection.test(track[1]!) && !mood && !language) {
    return selectionFor(request, { artists: splitArtists(track[2]!), title: track[1] });
  }
  if (!collection.test(query) && !mood && !language && !/\bby\b/i.test(query))
    return selectionFor(request, { artists: [], title: query });
  const names = query
    .replace(moodPattern, ' ')
    .replace(languagePattern, ' ')
    .replace(/\b(?:songs?|tracks?|tunes|music|gaane|gane|ke|ki|by|in|from)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (/\b(?:for|with|and play|like)\b/i.test(names)) return null;
  const artists = collection.test(query) || /\b(?:ke|by)\b/i.test(query);
  return selectionFor(request, {
    artists: artists ? splitArtists(names) : [],
    title: !artists && names ? names : undefined,
  });
}

// Only interpret explicit collections. A title like "Missing You" must remain a track.
export function themeSelection(command: string, inferred: Theme[] = []) {
  const exclusion = command.match(
    / (?:but no|without|excluding) (breakups?|heartbreak|romance|love|rain|sadness)[.!?]*$/i
  );
  const request = readRequest(exclusion ? command.slice(0, exclusion.index) : command);
  if (!request || request.personal) return null;
  const { query } = request;
  const collectionMatch = query.match(/^(.*?)\b(?:songs|music|tracks|gaane|gane)\b(.*)$/i);
  if (!collectionMatch) return null;
  const prefix = collectionMatch[1]!.trim();
  const tail = collectionMatch[2]!.trim();
  const likedOnly = /\b(?:liked|favourite|favorite)\b/i.test(prefix);
  const credit = tail.match(/(?:^| )by (.+?)(?= about | for |$)/i);
  const rest = (credit ? tail.replace(credit[0], '') : tail).trim();
  if (rest && !/^(?:about |for |that feel like |on )/i.test(rest)) return null;
  if (
    /\b(?:by|from|except|not|never|skip|instead|unless|then|timer|room|stop|play|add|queue|only|without|excluding|avoid|no)\b/i.test(
      rest
    )
  )
    return null;
  const description = prefix
    .replace(languagePattern, ' ')
    .replace(/\b(?:my|liked|favourite|favorite)\b/gi, ' ')
    .trim();
  if (description && !exactTheme(description) && description.toLowerCase() !== request.mood)
    return null;
  if (!rest && !exclusion && request.mood) return null;
  const keys = inferred.length ? inferred : themesOf(rest || description);
  if (!keys.length) return null;
  // Keep existing editorial handling of ordinary occasion requests.
  if (/^for /i.test(rest) && keys.length === 1 && keys[0] === 'night') return null;
  if (/^for /i.test(rest) && keys.length === 1 && keys[0] === 'rain' && !/night/i.test(rest))
    return null;
  if (rest && description && !request.mood) return null;
  const artists = credit ? splitArtists(credit[1]!) : [];
  return validateSelection({
    artists,
    themes: keys,
    excludeThemes: exclusion ? themesOf(exclusion[1]!) : undefined,
    language: request.language,
    mood: rest ? request.mood : undefined,
    likedOnly: likedOnly || undefined,
    limit: request.count ?? 20,
    playlist: request.playlist,
    excludeRecentDays: request.excludeRecentDays,
  });
}

export function parseMusic(command: string) {
  const themed = themeSelection(command);
  if (themed) return themed;
  const request = readRequest(command);
  return request ? localSelection(request) : null;
}
