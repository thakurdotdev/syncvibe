import type { QueueReference } from './queue';
import type { Music, AgentAction } from './actions';
import type { PlaylistChoice } from './playlists';

export type Refinement =
  | { field: 'artist' | 'mood' | 'language'; value: string }
  | { field: 'likedOnly'; value: true };
export type FollowUp =
  | { kind: 'refine'; change: Refinement }
  | { kind: 'save'; name: string }
  | { kind: 'replay'; minutes?: number }
  | { kind: 'forget' }
  | { kind: 'needsName' }
  | { kind: 'invalid' };

const moods = new Map(
  Object.entries({
    romantic: 'romantic',
    romance: 'romantic',
    sad: 'sad',
    party: 'party',
    chill: 'chill',
    calm: 'chill',
    soft: 'chill',
    workout: 'workout',
    retro: 'retro',
    old: 'retro',
    purane: 'retro',
    devotional: 'devotional',
    'hip hop': 'hiphop',
    रोमांटिक: 'romantic',
    उदास: 'sad',
    पुराने: 'retro',
  })
);
const languages = new Set(
  'hindi english punjabi bhojpuri haryanvi maithili tamil telugu marathi gujarati bengali kannada malayalam rajasthani odia assamese urdu'.split(
    ' '
  )
);

export function followUp(input: string): FollowUp | null {
  const text = input
    .trim()
    .replace(/[.!?।]+$/u, '')
    .replace(/^(?:please|actually)[, ]+/i, '');
  if (/^(?:forget (?:that|this selection)|start over|clear (?:the )?selection)$/i.test(text))
    return { kind: 'forget' };
  if (
    /^save (?:these(?: songs)?|those(?: songs)?|this(?: mix)?|it|them)(?: as a playlist)?$/i.test(
      text
    )
  )
    return { kind: 'needsName' };
  const save =
    text.match(/^save (?:these(?: songs)?|those(?: songs)?|this(?: mix)?|it|them) as (.+)$/i) ??
    text.match(/^(?:inko|ise|inhe|इन्हें|इसे) (.+?) (?:naam se save karo|नाम से सेव करो)$/iu);
  if (save) {
    const name = save[1]!.trim();
    if (
      !/^[\p{L}\p{M}\p{N} '’.-]{1,80}$/u.test(name) ||
      /\b(?:and|then|send|invite|share|play|instead|unless|if|cancel|delete|aur|not|never|don[’']?t|nahi|mat|but|or)\b|भेज|और/iu.test(
        name
      )
    )
      return { kind: 'invalid' };
    return { kind: 'save', name };
  }
  const replay = text.match(
    /^play (?:it|them|these|those|this mix|that mix)(?: for (\d{1,3}) (?:minutes?|mins?))?$/i
  );
  const timed = text.match(
    /^(?:ise|inko|इसे|इन्हें) (\d{1,3}) (?:minutes? ke liye chalao|मिनट के लिए चलाओ)$/iu
  );
  if (replay || timed) {
    const duration = replay?.[1] ?? timed?.[1];
    if (!duration) return { kind: 'replay' };
    const minutes = Number(duration);
    return minutes ? { kind: 'replay', minutes } : { kind: 'invalid' };
  }
  const add = text.match(
    /^(?:add (?:some )?(.+?) (?:too|as well)|also (?:add|include) (.+)|(.+?) (?:ko bhi add karo|को भी जोड़ो))$/iu
  );
  if (add) {
    const value = (add[1] ?? add[2] ?? add[3]!).trim();
    if (
      !/^[\p{L}\p{M} .'’-]{1,80}$/u.test(value) ||
      /\b(?:to|and|then|invite|send|share|room|playlist|queue|cohost|message|aur)\b|भेज|और/iu.test(
        value
      )
    )
      return { kind: 'invalid' };
    return { kind: 'refine', change: { field: 'artist', value } };
  }
  const only = text
    .toLowerCase()
    .match(
      /^(?:only|just|sirf|सिर्फ) (?:the |my )?(.+?)(?: ones| songs| tracks| wale| gaane| वाले| गाने)?$/u
    );
  const key = only?.[1];
  if (!key) return null;
  if (key === 'liked' || key === 'favourites' || key === 'favorites')
    return { kind: 'refine', change: { field: 'likedOnly', value: true } };
  const mood = moods.get(key);
  if (mood) return { kind: 'refine', change: { field: 'mood', value: mood } };
  if (languages.has(key)) return { kind: 'refine', change: { field: 'language', value: key } };
  return null;
}

export const selectionLifetime = 10 * 60 * 1000;

export type SelectionMemory = {
  owner: string;
  expires: number;
  music: Music;
  savedAs?: string;
  minutes?: number;
};

export function remember(
  owner: string,
  selection: Music,
  autoplay: boolean,
  savedAs?: string,
  now = Date.now()
): SelectionMemory {
  return {
    owner,
    expires: now + selectionLifetime,
    savedAs,
    music: {
      kind: 'music',
      sourcePlaylistId: selection.sourcePlaylistId,
      preview: !autoplay,
      songs: [...selection.songs],
      filters: {
        ...selection.filters,
        artists: [...selection.filters.artists],
        playlist: undefined,
      },
    },
  };
}

export function recall(memory: SelectionMemory | null, owner: string, now = Date.now()) {
  return memory && memory.owner === owner && now < memory.expires ? memory : null;
}

export function sameSelection(
  songs: Music['songs'],
  queue: Music['songs'],
  currentId: string | null
) {
  return (
    !!currentId &&
    songs.some((song) => song.id === currentId) &&
    songs.every((song, i) => queue[i]?.id === song.id)
  );
}

// Keep only the music selection and a scoped queue reference. Drafts, recordings and transcripts stay screen-local.
export function createSelectionStore() {
  let last: SelectionMemory | null = null;
  let queued: { owner: string; ref: QueueReference } | undefined;
  let queueExpiry: ReturnType<typeof setTimeout> | undefined;
  function clearQueue() {
    clearTimeout(queueExpiry);
    queued = undefined;
  }
  let expiry: ReturnType<typeof setTimeout> | undefined;
  function clear() {
    clearQueue();
    clearTimeout(expiry);
    last = null;
  }
  return {
    clear,
    queued(owner: string) {
      return queued?.owner === owner && queued.ref.expires > Date.now() ? queued.ref : undefined;
    },
    rememberQueue(owner: string, ref?: QueueReference) {
      clearQueue();
      if (!ref) return;
      queued = { owner, ref };
      queueExpiry = setTimeout(clearQueue, Math.max(0, ref.expires - Date.now()));
    },
    read: (owner: string) => recall(last, owner),
    save(selection: SelectionMemory) {
      clear();
      last = selection;
      expiry = setTimeout(
        () => {
          last = null;
        },
        Math.max(0, selection.expires - Date.now())
      );
    },
  };
}
export const recentSelection = createSelectionStore();

// A retry belongs to one open orb. Never retain transcripts or message drafts here.
export type Question =
  | Extract<AgentAction, { kind: 'clarify' }>
  | { kind: 'name'; selection: SelectionMemory }
  | { kind: 'choice'; choice: PlaylistChoice };
export function pendingQuestion(
  owner: string,
  question: Question,
  prompt: string,
  now = Date.now()
) {
  return { owner, question, prompt, expires: now + 60000 };
}
export type PendingQuestion = ReturnType<typeof pendingQuestion>;
export function questionFor(pending: PendingQuestion, owner: string, now = Date.now()) {
  return pending.owner === owner && now < pending.expires ? pending.question : undefined;
}
export function cancelsQuestion(text: string) {
  return /^(cancel|stop|never mind|no|नहीं|रद्द करो)[.!?।]?$/iu.test(text.trim());
}
export function failedMusicSearch(status: number | undefined, data: unknown, request = '') {
  // No server metadata arrives when a new search times out on the phone.
  if (
    (status === undefined || status === 503 || status === 504) &&
    !followUp(request) &&
    /^(?:please )?(?:play|find|recommend|suggest|put on) (?!it\b|this\b|that\b|these\b|those\b|them\b|on\b|here\b|there\b)/i.test(
      request.trim()
    )
  )
    return true;
  if (!data || typeof data !== 'object') return false;
  const result = data as { reason?: unknown; searched?: unknown };
  return (status === 422 && result.reason === 'no_matches') || result.searched === true;
}
