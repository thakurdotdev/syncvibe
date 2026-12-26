import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { MOODS } from '../../music/services/moods';
import { runSearch } from './groq.service';
import { themeSelection, readRequest, validateSelection, type Selection } from './music.logic';
import { moodHints, privateRequest } from './privacy.logic';
import {
  artistName,
  normalizeArtistFirst,
  resolveMusic,
  resolveTrack,
  trackRequest,
  tryAlbum,
} from './resolve.logic';

const connectors = new Set(
  'by from album movie film soundtrack songs tracks music gaane gane ke ki and aur for'.split(' ')
);
const contextWords = new Set(
  'something a the in to my mix of on long with some like mood perfect'.split(' ')
);

// Only expose the shape of a music request. Names and unmatched dictation stay in this closure.
function outline(query: string, language?: string) {
  const names: string[] = [];
  const pattern: string[] = [];
  const pending: string[] = [];
  const flush = () => {
    if (pending.length) {
      names.push(pending.splice(0).join(' '));
      pattern.push('ref' + names.length);
    }
  };
  const collection = /\b(songs|tracks|music|gaane|gane|something|mix)\b/i.test(query);
  let named = false;
  for (const token of query.replace(/,\s*| & /g, ' and ').split(/\s+/)) {
    const word = token.toLowerCase();
    if (connectors.has(word)) {
      flush();
      pattern.push(word);
      if (['by', 'from', 'album', 'movie', 'film', 'soundtrack'].includes(word)) named = true;
      if (word === 'for') named = false;
    } else if (
      !named &&
      (word === language ||
        (query.toLowerCase() === word && moodHints(word).includes(word)) ||
        (collection && (moodHints(word).includes(word) || contextWords.has(word))))
    ) {
      flush();
      pattern.push(word);
    } else pending.push(token);
  }
  flush();
  return { names, pattern };
}

export async function planMusic<T>(text: string, select: Parameters<typeof resolveMusic<T>>[1]) {
  if (text.length > 300 || privateRequest(text)) return null;
  const track = trackRequest(text);
  if (
    track &&
    (track.bare ||
      track.filters.language ||
      track.albumHint ||
      (track.filters.album && !track.filters.artists.length))
  )
    return resolveTrack(track, select);
  if (themeSelection(text)) return resolveMusic(text, select);
  const request = readRequest(text, true);
  if (!request || request.personal) return resolveMusic(text, select);
  normalizeArtistFirst(request);
  const library = /\b(?:my )?(?:liked|favourite|favorite) /i;
  const likedOnly =
    /\b(?:songs|tracks|music)\b/i.test(request.query) &&
    library.test(request.query.split(/\b(?:by|from|songs|tracks|music)\b/i)[0]!);
  const query = (likedOnly ? request.query.replace(library, '') : request.query)
    .replace(/\bfrom (?:the )?(?:album|movie|film|soundtrack) /i, 'from ')
    .replace(/\b(?:gaane|gane)\b/gi, 'songs')
    .replace(/\bke (?=.*\bsongs\b)/i, '');
  const { names, pattern } = outline(query, request.language);
  const refs = names.map((_, i) => 'ref' + (i + 1));
  const ref = { type: 'string', enum: refs };
  const hints = moodHints(pattern.join(' '));
  const collection = pattern.some((word) =>
    ['songs', 'tracks', 'music', 'gaane', 'gane'].includes(word)
  );
  const source = ['from', 'album', 'movie', 'film', 'soundtrack'].find((key) =>
    pattern.includes(key)
  );
  const tool: Tool = {
    name: 'search_catalog',
    description:
      'Combine catalog filters. Use each reference exactly once. Names are resolved locally. Listener taste, count and history exclusions are applied automatically.',
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ...(refs.length
          ? {
              ...(!collection ? { title: ref } : {}),
              ...(source ? { album: ref } : {}),
              // Groq frequently emits a scalar for a single performer.
              artists: {
                anyOf: [ref, { type: 'array', items: ref, maxItems: 4, uniqueItems: true }],
              },
            }
          : {}),
        ...(request.language ? { language: { type: 'string', enum: [request.language] } } : {}),
        ...(likedOnly ? { likedOnly: { type: 'boolean', enum: [true] } } : {}),
        ...(request.mood || hints.length
          ? {
              mood: {
                type: 'string',
                enum: request.mood ? [request.mood] : MOODS.map((m) => m.key),
              },
            }
          : {}),
      },
    },
  };
  const decode = (content: string) => {
    try {
      const data = JSON.parse(content);
      if (
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data) ||
        Object.keys(data).some((key) => !Object.hasOwn(tool.inputSchema.properties!, key))
      )
        return null;
      const { title, album, mood, language } = data;
      const artists =
        typeof data.artists === 'string'
          ? [data.artists]
          : data.artists === undefined
            ? []
            : data.artists;
      if (
        !Array.isArray(artists) ||
        (language !== undefined && language !== request.language) ||
        (data.likedOnly !== undefined && data.likedOnly !== true) ||
        (mood !== undefined &&
          (!MOODS.some((m) => m.key === mood) || (request.mood && request.mood !== mood)))
      )
        return null;
      const used = [...artists, ...[title, album].filter((v) => v !== undefined)];
      if (used.length !== refs.length || !refs.every((id) => used.includes(id))) return null;
      const after = (key: string) => pattern[pattern.indexOf(key) + 1];
      if (pattern.includes('by') && !artists.includes(after('by'))) return null;
      if (source ? !album || album !== after(source) : album !== undefined) return null;
      if (artists.length > 4) return null;
      if (pattern.length === 1 && refs.length && !title) return null;
      if (
        pattern.includes('by') &&
        pattern[0]?.startsWith('ref') &&
        pattern[1] === 'by' &&
        title !== pattern[0]
      )
        return null;
      if (hints.length && !request.mood && !mood) return null;
      return {
        title,
        album,
        ...(refs.length ? { artists } : {}),
        mood: request.mood ?? mood,
        language: request.language,
        likedOnly: likedOnly || undefined,
      };
    } catch {
      return null;
    }
  };
  let result: { filters: Selection; songs: T[] } | undefined;
  const name = (id: string) => names[refs.indexOf(id)];
  await runSearch(
    tool,
    { pattern, likedOnly },
    'Interpret an ordered music request. Call search_catalog. A standalone ref is normally a title. Before songs or ke, or after by, refs are performers. After from or album use album. Map musical descriptions to a mood. Never invent or discard a reference.',
    decode,
    async (args) => {
      const filters = validateSelection({
        ...args,
        title: name(args.title),
        album: name(args.album),
        artists: (args.artists ?? []).map((id: string) => artistName(name(id)!)),
        limit: request.count ?? (args.title ? 1 : 20),
        playlist: request.playlist,
        excludeRecentDays: request.excludeRecentDays,
      });
      if (!filters) return false;
      if (
        result &&
        (!args.mood ||
          result.filters.mood === args.mood ||
          filters.title !== result.filters.title ||
          filters.album !== result.filters.album ||
          JSON.stringify(filters.artists) !== JSON.stringify(result.filters.artists))
      )
        return false;
      const songs = await select(
        filters,
        filters.artists.length && !filters.title ? 'exactArtist' : undefined,
        likedOnly ? [] : hints
      );
      result = { filters, songs };
      return songs.length > 0;
    },
    hints.length > 0 && !request.mood
  );
  if (result && !result.songs.length) {
    const album = await tryAlbum(text, result.filters, select);
    if (album) return album;
  }
  if (result && (result.songs.length || pattern.length !== 1 || !refs.length)) return result;
  // Never drop a library or album restriction on provider failure.
  if (likedOnly || source) return null;
  return resolveMusic(text, select);
}
