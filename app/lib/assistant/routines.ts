import type { Music } from './actions';

type Filters = Omit<Music['filters'], 'playlist'>;
export type Routine = { name: string; filters: Filters; minutes?: number };
type Command =
  | { kind: 'run'; name: string; minutes?: number; language?: string }
  | { kind: 'remember' | 'replace' | 'forget'; name: string }
  | { kind: 'describe'; name: string }
  | { kind: 'list' }
  | { kind: 'invalid' };

const builtins: Routine[] = [
  { name: 'Gym', filters: { artists: [], mood: 'workout', limit: 25 } },
  { name: 'Night', filters: { artists: [], mood: 'chill', limit: 20 }, minutes: 30 },
  { name: 'For you', filters: { artists: [], personal: true, limit: 20 } },
];
const key = (name: string) => name.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
const validName = (name: string) =>
  /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} '’-]{0,39}$/u.test(name) &&
  !/\b(?:and|then|send|share|invite|delete|forget|cancel|ignore|password|otp|pin|timer|routine|mode|unless|not|never|instead|play|stop|remove|if)\b|भेज|और|नहीं/iu.test(
    name
  );
const validMinutes = (n: unknown) =>
  typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 999;

export function routineCommand(input: string): Command | null {
  const text = input
    .trim()
    .replace(/[.!?।]+$/, '')
    .replace(/\s+/g, ' ')
    .replace(/^please /i, '');
  if (/^(?:(?:show|list) (?:me )?(?:my )?routines|my routines|what are my routines)$/i.test(text))
    return { kind: 'list' };
  if (/^(?:send|message|share|invite|text|create|make|add) /i.test(text)) return null;
  const replace = text.match(
    /^(?:replace|update) (?:my )?(.+?) (?:routine|mode) with (?:this|these|this mix|this selection)$/i
  );
  if (replace)
    return validName(replace[1]!) ? { kind: 'replace', name: replace[1]! } : { kind: 'invalid' };
  const write = text.match(
    /^(remember|save|replace|update) (?:this|these|this mix|this selection) as (?:my )?(.+?) (?:routine|mode)$/i
  );
  if (write)
    return validName(write[2]!)
      ? { kind: /replace|update/i.test(write[1]!) ? 'replace' : 'remember', name: write[2]! }
      : { kind: 'invalid' };
  const management = text.match(
    /^(forget|remove|delete|describe|show|reset) (?:my )?(.+?) (?:routine|mode)$/i
  );
  if (management)
    return validName(management[2]!)
      ? {
          kind: /describe|show/i.test(management[1]!) ? 'describe' : 'forget',
          name: management[2]!,
        }
      : { kind: 'invalid' };
  const duration = text.match(/ for (\d{1,3}) (?:minutes?|mins?)$/i);
  const minutes = duration ? Number(duration[1]) : undefined;
  const subject = duration ? text.slice(0, duration.index) : text;
  const personal =
    /^play (?:something (?:i['’]ll|i will) love|something for me|my recommendations|music for me|my personal mix)$/i.test(
      subject
    );
  const run = subject.match(
    /^(?:(?:start|run|play|activate) )?(?:my )?(.+?) (?:routine|mode)(?: in ([a-z]+))?$/i
  );
  if (!personal && !run) {
    if (
      /^(?:remember|replace|update|forget|run|start|save|gym mode|night mode)\b.*\b(?:routine|mode)\b/i.test(
        text
      ) ||
      /^(?:gym|night) mode /i.test(text)
    )
      return { kind: 'invalid' };
    return null;
  }
  const name = personal ? 'For you' : run![1]!;
  if (!validName(name) || (minutes !== undefined && !validMinutes(minutes)))
    return { kind: 'invalid' };
  return { kind: 'run', name, minutes, language: run?.[2]?.toLowerCase() };
}

// Store a recipe only. In particular, never persist a transcript, track URLs or an execution plan.
export function recipe(name: string, filters: Music['filters'], minutes?: number): Routine {
  if (
    typeof name !== 'string' ||
    !validName(name) ||
    (minutes !== undefined && !validMinutes(minutes)) ||
    !Array.isArray(filters?.artists) ||
    filters.artists.length > 4 ||
    filters.artists.some((a) => typeof a !== 'string' || a.length > 80) ||
    [filters.themes, filters.excludeThemes].some(
      (list) =>
        list !== undefined &&
        (!Array.isArray(list) ||
          !list.length ||
          list.length > 4 ||
          list.some((t) => typeof t !== 'string' || !/^[a-z]{1,32}$/.test(t)))
    ) ||
    [filters.title, filters.album, filters.mood, filters.language].some(
      (v) => v !== undefined && (typeof v !== 'string' || !v.trim() || v.length > 80)
    ) ||
    [filters.personal, filters.likedOnly, filters.mostPlayed].some(
      (v) => v !== undefined && typeof v !== 'boolean'
    ) ||
    (filters.excludeRecentDays !== undefined &&
      (!Number.isInteger(filters.excludeRecentDays) ||
        filters.excludeRecentDays < 1 ||
        filters.excludeRecentDays > 365)) ||
    !Number.isInteger(filters.limit) ||
    filters.limit < 1 ||
    filters.limit > 50
  )
    throw new Error('Invalid music routine.');
  const { artists, mood, language, album, title, limit, excludeRecentDays, personal, likedOnly } =
    filters;
  return {
    name,
    minutes,
    filters: {
      artists: [...artists],
      ...(filters.themes && { themes: [...filters.themes] }),
      ...(filters.excludeThemes && { excludeThemes: [...filters.excludeThemes] }),
      mood,
      language,
      album,
      title,
      limit,
      excludeRecentDays,
      personal,
      ...(filters.mostPlayed && { mostPlayed: true }),
      likedOnly,
    },
  };
}

export type RoutineStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};
export async function resolveRoutine(
  command: Command,
  owner: string,
  storage: RoutineStorage,
  active: () => boolean,
  selection?: { filters: Music['filters']; minutes?: number }
): Promise<{ routine: Routine } | { message: string } | undefined> {
  if (command.kind === 'invalid') throw new Error('Try “Gym mode” or “Run my driving routine”.');
  const id = 'assistant-routines-v1:' + owner;
  let saved: Routine[];
  try {
    const raw = await storage.getItem(id);
    const entries: Routine[] = raw === null ? [] : JSON.parse(raw);
    saved = entries.map((r) => recipe(r.name, r.filters, r.minutes));
  } catch {
    throw new Error('Couldn’t read your routines on this phone.');
  }
  if (!active()) return;
  if (command.kind === 'list') {
    const names = new Map(builtins.map((r) => [key(r.name), r.name]));
    for (const r of saved) names.set(key(r.name), r.name);
    return {
      message:
        'Your routines · ' +
        [...names.values()].join(', ') +
        '. Say “Run my gym routine” to start.',
    };
  }
  const matches = (r: Routine) => key(r.name) === key(command.name);
  const custom = saved.find(matches);
  const preset = builtins.find(matches);
  const routine = custom ?? preset;
  if (command.kind === 'run' || command.kind === 'describe') {
    if (!routine) throw new Error('No such routine. Say “List my routines” to see them.');
    if (command.kind === 'describe') {
      const f = routine.filters;
      const details = [
        f.mostPlayed ? 'Most played' : f.personal ? 'Personal recommendations' : f.mood,
        f.themes?.join(', '),
        f.excludeThemes ? 'Without ' + f.excludeThemes.join(', ') : null,
        f.language,
        f.title,
        f.album,
        ...f.artists,
        f.likedOnly ? 'Liked songs only' : null,
        f.excludeRecentDays ? 'Exclude last ' + f.excludeRecentDays + ' days' : null,
        'Up to ' + f.limit + ' songs',
        routine.minutes ? routine.minutes + ' minutes' : 'No timer',
      ].filter(Boolean);
      return { message: routine.name + ' · ' + details.join(' · ') };
    }
    if (command.language && (routine.filters.personal || routine.filters.mostPlayed))
      throw new Error('Use a language with Gym or Night mode.');
    return {
      routine: recipe(
        routine.name,
        { ...routine.filters, language: command.language ?? routine.filters.language },
        command.minutes ?? routine.minutes
      ),
    };
  }
  const updated = saved.filter((r) => !matches(r));
  let message: string;
  if (command.kind === 'forget') {
    if (!custom)
      throw new Error(
        preset ? 'That routine already uses its defaults.' : 'No saved routine with that name.'
      );
    message = preset
      ? 'Restored ' + preset.name + ' defaults.'
      : 'Forgot ' + custom.name + ' routine.';
  } else {
    if (!selection) throw new Error('Play or preview a music selection first.');
    if (routine && command.kind !== 'replace')
      throw new Error(
        'That name is in use. Say “Replace my ' + routine.name + ' routine with this”.'
      );
    if (!routine && command.kind === 'replace')
      throw new Error('No routine with that name to replace.');
    const next = recipe(command.name, selection.filters, selection.minutes);
    updated.push(next);
    message =
      'Saved on this phone. Say “' +
      next.name +
      ' mode”' +
      (next.minutes ? ' to play for ' + next.minutes + ' minutes.' : ' to start.');
  }
  try {
    await storage.setItem(id, JSON.stringify(updated));
  } catch {
    throw new Error('Couldn’t save the change on this phone.');
  }
  return { message };
}
