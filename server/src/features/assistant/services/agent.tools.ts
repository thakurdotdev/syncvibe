import type { Tool } from '@modelcontextprotocol/sdk/types.js';
export type AgentContext = (name: string, args: Record<string, unknown>) => Promise<string[]>;
const name = { type: 'string', minLength: 1, maxLength: 80 };
const minutes = { type: 'integer', minimum: 1, maximum: 999 };
const options = (...values: string[]) => ({ type: 'string', enum: values });
function tool(
  name: string,
  description: string,
  properties: Record<string, object> = {},
  required: string[] = []
): Tool {
  return {
    name,
    description,
    inputSchema: { type: 'object', additionalProperties: false, properties, required },
  };
}
export const lookups = [
  tool('get_queue', 'Current track followed by upcoming tracks.'),
  tool('list_devices', 'Connected playback devices, local and active status.'),
  tool('get_room_state', 'Current room and participants.'),
  tool('get_selection', 'Last assistant music selection on this device.'),
  tool('list_playlists', 'Recent saved playlist names, newest first.'),
  tool('get_music_preferences', 'Preferred languages and artists.'),
  tool(
    'get_listening_history',
    'Recently played songs, newest first. daysAgo=1 for yesterday, 0 for today.',
    { daysAgo: { type: 'integer', minimum: 0, maximum: 365 } }
  ),
  tool(
    'search_contacts',
    'Find existing chat partners using a name from the user request.',
    { query: name },
    ['query']
  ),
  tool(
    'get_recent_chats',
    'Recent chat partner names in chronological order, latest first. No message text.'
  ),
];
export const lookupNames = new Set(lookups.map((t) => t.name));
export const additionalTools = [
  ...lookups,
  tool(
    'show_context',
    'Display one previous lookup to answer the user.',
    { source: options(...lookupNames) },
    ['source']
  ),
  tool(
    'manage_routine',
    'Run, list, describe or manage a named local routine. Remember and replace use the previous selection.',
    {
      action: options('run', 'list', 'describe', 'remember', 'replace', 'forget'),
      name,
      minutes,
      language: name,
    },
    ['action']
  ),
  tool(
    'refine_selection',
    'Refine the last music selection or replay it. For likedOnly set value to true.',
    {
      field: options('artist', 'language', 'mood', 'likedOnly', 'replay'),
      value: { anyOf: [name, { type: 'boolean' }] },
      minutes,
    },
    ['field']
  ),
  tool(
    'manage_playlist',
    'Add or remove one named song or the current song from an existing playlist. Omit title for the current track. The user reviews the edit.',
    { action: options('add', 'remove'), name, title: name },
    ['action', 'name']
  ),
  tool(
    'set_volume',
    'Set the local music player volume as an absolute percentage.',
    { percent: { type: 'integer', minimum: 0, maximum: 100 } },
    ['percent']
  ),
  tool(
    'seek_playback',
    'Seek to an absolute song position or skip forward or back by seconds.',
    {
      mode: options('absolute', 'forward', 'back'),
      seconds: { type: 'integer', minimum: 0, maximum: 86400 },
    },
    ['mode', 'seconds']
  ),
];
export type ExtraPlan =
  | { kind: 'answer'; message: string }
  | { kind: 'volume'; percent: number }
  | { kind: 'seek'; mode: 'absolute' | 'forward' | 'back'; seconds: number }
  | { kind: 'playlist_edit'; action: 'add' | 'remove'; name: string; title?: string }
  | {
      kind: 'routine';
      command: {
        kind: 'run' | 'list' | 'describe' | 'remember' | 'replace' | 'forget';
        name?: string;
        minutes?: number;
        language?: string;
      };
    }
  | {
      kind: 'follow';
      command:
        | { kind: 'replay'; minutes?: number }
        | { kind: 'refine'; change: { field: string; value: string | true } };
    };
export function extraPlan(
  name: string,
  args: Record<string, unknown>,
  literal: (value: unknown) => boolean,
  results: Map<string, string[]>
): ExtraPlan | null {
  const minutes = args.minutes as number | undefined;
  switch (name) {
    case 'show_context': {
      const rows = results.get(String(args.source));
      return rows
        ? { kind: 'answer', message: rows.length ? rows.join(' · ') : 'Nothing found.' }
        : null;
    }
    case 'set_volume':
      return { kind: 'volume', percent: Number(args.percent) };
    case 'seek_playback':
      return {
        kind: 'seek',
        mode: args.mode as 'absolute' | 'forward' | 'back',
        seconds: Number(args.seconds),
      };
    case 'manage_playlist':
      if (
        (!literal(args.name) && !results.get('list_playlists')?.includes(String(args.name))) ||
        (args.title && !literal(args.title))
      )
        return null;
      return {
        kind: 'playlist_edit',
        action: args.action as 'add' | 'remove',
        name: String(args.name),
        title: args.title as string | undefined,
      };
    case 'manage_routine': {
      if (args.action !== 'run' && (minutes || args.language)) return null;
      if (args.action === 'list') return { kind: 'routine', command: { kind: 'list' } };
      if (!literal(args.name) || String(args.name).length > 40) return null;
      return {
        kind: 'routine',
        command: {
          kind: args.action as 'run' | 'describe' | 'remember' | 'replace' | 'forget',
          name: String(args.name),
          minutes,
          language: args.language as string | undefined,
        },
      };
    }
    case 'refine_selection':
      if (args.field === 'replay') return { kind: 'follow', command: { kind: 'replay', minutes } };
      if (
        minutes ||
        (args.field === 'likedOnly' ? args.value !== true : typeof args.value !== 'string') ||
        (args.field === 'artist' && !literal(args.value))
      )
        return null;
      return {
        kind: 'follow',
        command: {
          kind: 'refine',
          change: { field: String(args.field), value: args.value as string | true },
        },
      };
    default:
      return null;
  }
}
