import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { LANGUAGES } from '../../music/services/taste.logic';
import { MOODS } from '../../music/services/moods';
import { withTools } from './catalog.mcp';
import { complete } from './groq.service';
import { validateSelection, type Selection } from './music.logic';
import { privateRequest } from './privacy.logic';
import { artistName, resolveMusic } from './resolve.logic';

type RoomSummary = { id: number; name: string; songCount: number };
type Song = Record<string, unknown>;
type Select = (filters: Selection, match?: 'exactArtist') => Promise<Song[]>;
type Plan =
  | { kind: 'music'; filters: Selection; songs: Song[]; preview: boolean; playRequested?: boolean }
  | { kind: 'create_room'; name?: string; songs: Song[] }
  | { kind: 'saved_rooms'; rooms: RoomSummary[] }
  | { kind: 'invite' | 'cohost'; person: string }
  | { kind: 'message'; recipient: string; body: string }
  | { kind: 'share'; recipient: string }
  | { kind: 'timer'; minutes: number }
  | { kind: 'control'; action: string }
  | { kind: 'now_playing' };

const field = { type: 'string', minLength: 1, maxLength: 80 };
const optionalName = {
  type: 'string',
  maxLength: 80,
  description: 'Exact name from the request or empty if not given.',
};
const music = {
  type: 'object',
  additionalProperties: false,
  properties: {
    title: field,
    album: field,
    artists: { anyOf: [field, { type: 'array', items: field, minItems: 1, maxItems: 4 }] },
    language: { type: 'string', enum: [...LANGUAGES] },
    mood: { type: 'string', enum: MOODS.map((m) => m.key) },
    likedOnly: { type: 'boolean' },
    personal: { type: 'boolean', description: 'Only for an unfiltered personal mix.' },
    limit: { type: 'integer', minimum: 1, maximum: 50 },
    excludeRecentDays: { type: 'integer', minimum: 1, maximum: 365 },
  },
};
function tool(
  name: string,
  description: string,
  properties: Record<string, object>,
  required: string[] = []
): Tool {
  return {
    name,
    description,
    inputSchema: { type: 'object', additionalProperties: false, properties, required },
  };
}
const tools = [
  tool(
    'search_music',
    'Play or find songs for the listener, including liked songs, artist mixes, mood requests and recommendations. Set play=true for listening and false for browsing. Supply playlist only to create a new playlist. For create-and-play requests include both playlist and play=true.',
    { music, play: { type: 'boolean' }, playlist: field },
    ['music', 'play']
  ),
  tool(
    'create_room',
    'Only for explicitly creating a shared listening room. Copy its name from the request. Include music only for a requested starting queue.',
    { name: optionalName, music }
  ),
  tool('saved_rooms', 'Show saved rooms or reopen one by its name.', { name: optionalName }),
  tool(
    'draft_message',
    'Draft a direct message to one recipient for review. Copy the recipient and message body verbatim, preserving punctuation.',
    { recipient: field, body: { type: 'string', minLength: 1, maxLength: 300 } },
    ['recipient', 'body']
  ),
  tool(
    'share_song',
    'Draft sharing the currently playing song with one named recipient.',
    { recipient: field },
    ['recipient']
  ),
  tool('invite', 'Invite a person to the current listening room.', { person: field }, ['person']),
  tool('cohost', 'Promote a member of the current room to co-host.', { person: field }, ['person']),
  tool(
    'control',
    'Control personal playback.',
    { action: { type: 'string', enum: ['pause', 'resume', 'next', 'previous'] } },
    ['action']
  ),
  tool(
    'timer',
    'Set a sleep timer in minutes or use zero to cancel it.',
    { minutes: { type: 'integer', minimum: 0, maximum: 999 } },
    ['minutes']
  ),
  tool(
    'now_playing',
    'Look up the current song and singer when asked what is playing or what I am listening to.',
    { detail: { type: 'string', enum: ['song', 'artist'] } }
  ),
];
const validator = new AjvJsonSchemaValidator();
const validators = new Map(tools.map((t) => [t.name, validator.getValidator(t.inputSchema)]));
const instructions = `Choose one SyncVibe tool for the user's explicit request in any language. Return no tool if unsupported, negated, ambiguous or requiring unrelated actions. Never invent people, names or IDs. Default to search_music with play=true for any request to hear music, including favourites. Never create a room unless the user explicitly asks to start a shared session. For a request like "start group music Fiesta", call create_room with name "Fiesta" and omit music. Use now_playing for questions about the current song. Use saved_rooms without a name to list all rooms. For a room with songs include music filters in the same call. For songs preserve every explicit singer, song, album, language, count, liked-only and history constraint. Use catalog spelling in Latin script. Never substitute another singer. For playlists propose a name if omitted. Use personal=true when a playlist has no song constraints. Draft a message only with a specific recipient and verbatim text. Use share_song only for the current song. Do not claim any action succeeded. The app confirms room actions.`;

export async function assistantPlan(
  text: string,
  select: Select,
  signal: AbortSignal,
  savedRooms: () => Promise<RoomSummary[]>,
  fallbackSelect: Select = select
): Promise<Plan | null> {
  if (!text.trim() || text.length > 300 || privateRequest(text, true) || signal.aborted)
    return null;
  let plan: Plan | null = null;
  const execute = async (name: string, args: Record<string, unknown>) => {
    if (!validators.get(name)?.(args).valid || signal.aborted) return 'invalid';
    const literal = (value: unknown) =>
      typeof value === 'string' &&
      !!value.trim() &&
      text.toLowerCase().includes(value.trim().toLowerCase());
    const roomName = typeof args.name === 'string' ? args.name.trim() || undefined : undefined;
    if (roomName && !literal(roomName)) return 'invalid';
    switch (name) {
      case 'draft_message':
      case 'share_song': {
        if (!literal(args.recipient)) return 'invalid';
        const recipient = String(args.recipient).trim();
        if (name === 'share_song') {
          plan = { kind: 'share', recipient };
          break;
        }
        const body = String(args.body).trim();
        if (!body || !text.includes(body)) return 'invalid';
        plan = { kind: 'message', recipient, body };
        break;
      }
      case 'control':
        plan = { kind: name, action: String(args.action) };
        break;
      case 'timer':
        plan = { kind: name, minutes: Number(args.minutes) };
        break;
      case 'now_playing':
        plan = { kind: name };
        break;
      case 'saved_rooms': {
        const rooms = (await savedRooms())
          .filter((room) => !roomName || room.name.toLowerCase() === roomName.toLowerCase())
          .map(({ id, name, songCount }) => ({ id, name, songCount }));
        plan = { kind: name, rooms };
        break;
      }
      case 'invite':
      case 'cohost':
        if (!literal(args.person)) return 'invalid';
        plan = { kind: name, person: String(args.person).trim() };
        break;
      case 'create_room':
      case 'search_music': {
        if (name === 'create_room' && !args.music) {
          plan = { kind: name, name: roomName, songs: [] };
          break;
        }
        const query = args.music as Partial<Selection>;
        const artists = typeof query.artists === 'string' ? [query.artists] : (query.artists ?? []);
        const filters = validateSelection({
          ...query,
          personal: args.playlist && !Object.keys(query).length ? true : query.personal,
          artists: artists.map(artistName),
          playlist: args.playlist,
          limit: query.limit ?? (query.title ? 1 : 20),
        });
        if (!filters || (filters.playlist && privateRequest(filters.playlist))) return 'invalid';
        const songs = await select(
          filters,
          filters.artists.length && !filters.title ? 'exactArtist' : undefined
        );
        if (!songs.length || signal.aborted) return 'empty';
        plan =
          name === 'create_room'
            ? { kind: name, name: roomName, songs }
            : {
                kind: 'music',
                songs,
                filters,
                preview: args.play !== true || !!filters.playlist,
                ...(filters.playlist && args.play === true ? { playRequested: true } : {}),
              };
        break;
      }
      default:
        return 'invalid';
    }
    return 'ready';
  };
  return withTools(tools, execute, async (client) => {
    const registry = await client.listTools();
    const choice = await complete(
      {
        tools: registry.tools.map(({ name, description, inputSchema }) => ({
          type: 'function',
          function: { name, description, parameters: inputSchema },
        })),
        messages: [
          { role: 'system', content: instructions },
          { role: 'user', content: text },
        ],
      },
      AbortSignal.any([signal, AbortSignal.timeout(5500)])
    ).catch(() => null);
    // Reserve time for a catalog lookup on provider failure. Never reinterpret an abstention.
    if (
      !choice &&
      !signal.aborted &&
      /^play [\p{L}\p{M}\p{N} '’.-]+$/iu.test(text.trim()) &&
      !/\b(?:no|not|never|don['’]?t|without|unless|if|instead|later|nahi|mat|except|and|then|aur|send|share|invite|room|playlist|timer|pause|skip|next|previous|stop|volume|cancel|cohost)\b|मत|भेज|और/iu.test(
        text
      )
    ) {
      const result = await resolveMusic(text, fallbackSelect);
      if (result?.songs.length && !result.filters.playlist && !signal.aborted)
        return { kind: 'music' as const, ...result, preview: false };
    }
    const calls = choice?.message?.tool_calls;
    if (signal.aborted || choice?.finish_reason !== 'tool_calls' || calls?.length !== 1)
      return null;
    const fn = calls[0]?.function;
    if (!fn || !validators.has(fn.name) || typeof fn.arguments !== 'string') return null;
    let args;
    try {
      args = JSON.parse(fn.arguments);
    } catch {
      return null;
    }
    if (!validators.get(fn.name)?.(args).valid) return null;
    const response = await client.callTool({ name: fn.name, arguments: args });
    if (response.isError) throw new Error('Assistant tool unavailable');
    return signal.aborted ? null : plan;
  });
}
