import type { Music } from './actions';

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

export const selectionLifetime = 5 * 60 * 1000;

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
