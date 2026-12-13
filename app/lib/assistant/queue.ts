import type { Song } from '@/types/song';

type Target = { title: string; artist?: string } | { position: number } | { reference: true };
export type QueueCommand = { operation: 'next' | 'append' | 'move' | 'remove'; target: Target };
export type Entry = { id: string; song: Song };
export type QueueEdit = {
  operation: 'next' | 'append' | 'move' | 'remove';
  song: Song;
  itemId?: string;
};

function target(raw: string): Target | null {
  const text = raw.trim().replace(/^the /i, '');
  if (/^(?:this|that)(?: song| track)?$|^it$/i.test(text)) return { reference: true };
  const ordinal = text.match(
    /^(first|second|third|fourth|fifth|\d{1,2}(?:st|nd|rd|th)?) (?:song|track)$/i
  );
  const number = text.match(/^(?:song|track|number) (?:number )?(\d{1,2})$/i);
  if (ordinal || number) {
    const value = (ordinal ?? number)![1]!.toLowerCase();
    const position =
      parseInt(value, 10) || ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(value) + 1;
    return position ? { position } : null;
  }
  if (
    !text ||
    text.length > 100 ||
    /\b(?:queue|next|then|and|or|instead|unless|if|not|don't|never|all|everything|send|share|invite|delete|remove|cancel|playlist|timer|skip|aur|mat|nahi)\b|[,;?!]|मत|नहीं/iu.test(
      text
    )
  )
    return null;
  const [title, artist, extra] = raw.trim().split(/ by /i);
  if (!title || extra !== undefined || !/[\p{L}\p{N}]/u.test(title)) return null;
  return { title, artist };
}

export function queueCommand(input: string): QueueCommand | 'invalid' | null {
  const text = input
    .trim()
    .replace(/[.!।]+$/, '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:please |can you |could you )/i, '');
  if (/^(?:send|share|message|text) /i.test(text)) return null;
  if (
    /^(?:remove|delete|drop) (?:the )?next(?: song| track)?(?: (?:from|in) (?:the |my )?queue)?$|^agla (?:gana|gaana) (?:queue se )?hata do$/i.test(
      text
    )
  )
    return { operation: 'remove', target: { position: 1 } };
  if (/^(?:play )?next(?: song| track)?$/i.test(text)) return null;
  const remove = text.match(/^(?:remove|delete|drop) (.+?) from (?:the |my )?queue$/i);
  const next = text.match(
    /^(add|put|move|play|queue) (.+?) (?:as |to |in |at )?(?:the )?(?:up )?next(?: (?:in (?:the )?)?queue)?$/i
  );
  const front = text.match(/^(?:play|queue) next[: ]+(.+)$/i);
  const hindi = text.match(
    /^(.+?) (?:ko )?next (?:play karo|lagao|bajao|queue (?:me|mein) (?:daal do|add karo))$/i
  );
  const append = text.match(/^(?:add|put) (.+?) (?:to|in|at the end of) (?:the |my )?queue$/i);
  const raw = remove?.[1] ?? next?.[2] ?? front?.[1] ?? hindi?.[1] ?? append?.[1];
  if (!raw) {
    return /^(?:add|put|move|remove|delete|drop|queue|play) .*\bqueue\b|^(?:add|put|move|remove|delete|drop) .*\bnext\b/i.test(
      text
    )
      ? 'invalid'
      : null;
  }
  const parsed = target(raw);
  if (!parsed) return 'invalid';
  return {
    operation: remove
      ? 'remove'
      : append
        ? 'append'
        : next?.[1]?.toLowerCase() === 'move'
          ? 'move'
          : 'next',
    target: parsed,
  };
}

const key = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
function matches(song: Song, target: Extract<Target, { title: string }>) {
  const name = song.name || song.title || '';
  if (
    key(name) !== key(target.title) &&
    key(name.replace(/\s*(?:\(|\[|-)\s*from\b.*$/i, '')) !== key(target.title)
  )
    return false;
  return (
    !target.artist ||
    song.artist_map?.primary_artists?.some((a) => key(a.name) === key(target.artist!))
  );
}

// Resolve positions only against upcoming items. A move or removal may never fetch a replacement.
export async function planQueue(
  command: QueueCommand,
  upcoming: Entry[],
  current: Song,
  reference: Song | undefined,
  search: (q: string) => Promise<Song[]>
): Promise<QueueEdit> {
  const { operation, target } = command;
  let entry: Entry | undefined;
  let song: Song | undefined;
  if ('position' in target) {
    entry = upcoming[target.position - 1];
    if (!entry)
      throw new Error(
        target.position === 1 ? 'There’s no next song.' : 'That queue position is empty.'
      );
  } else if ('reference' in target) {
    if (!reference) throw new Error('Which song? Say its title or “Move the third song to next”.');
    entry = upcoming.find((item) => item.song.id === reference.id);
    song = reference;
  } else {
    const found = upcoming.filter((item) => matches(item.song, target));
    if (found.length > 1) throw new Error('Several songs match. Say the artist or queue position.');
    entry = found[0];
    if (!entry && (operation === 'next' || operation === 'append')) {
      const results = await search(target.title);
      song = results.find(
        (s) => s.id && s.download_url?.some((url) => url.link) && matches(s, target)
      );
      if (!song) throw new Error('No exact song match. Try the title and artist.');
      entry = upcoming.find((item) => item.song.id === song!.id);
    }
  }
  song = entry?.song ?? song;
  if (
    !song?.id ||
    (!entry && (operation === 'remove' || (operation === 'move' && !('reference' in target))))
  )
    throw new Error('That song isn’t in the upcoming queue.');
  if (song.id === current.id) throw new Error('That song is already playing.');
  if (entry && operation === 'append') throw new Error(song.name + ' is already queued.');
  if (entry && operation !== 'remove' && entry.id === upcoming[0]?.id)
    throw new Error(song.name + ' is already next.');
  return {
    operation:
      operation === 'remove'
        ? 'remove'
        : entry
          ? 'move'
          : operation === 'append'
            ? 'append'
            : 'next',
    song,
    itemId: entry?.id,
  };
}

export function moveAfterCurrent(items: Entry[], currentId: string, targetId: string) {
  const rest = items.filter((item) => item.id !== targetId);
  const index = rest.findIndex((item) => item.id === currentId);
  if (index < 0 || rest.length !== items.length - 1)
    throw new Error('The queue changed. Try again.');
  const ids = rest.map((item) => item.id);
  ids.splice(index + 1, 0, targetId);
  return ids;
}

type QueueView = {
  source: 'local' | 'shared' | 'room';
  groupId?: string;
  current: Entry;
  upcoming: Entry[];
  revision: number | Song[];
};
export type QueueReference = { scope: string; itemId: string; songId: string; expires: number };
const scope = (view: QueueView) => (view.source === 'room' ? 'room-' + view.groupId : view.source);

export function referencedSong(view: QueueView, ref: QueueReference, now = Date.now()) {
  if (ref.scope !== scope(view) || now >= ref.expires) return;
  return view.upcoming.find((entry) => entry.id === ref.itemId && entry.song.id === ref.songId)
    ?.song;
}

export function assertSameQueue(before: QueueView, after: QueueView) {
  if (
    scope(before) !== scope(after) ||
    before.current.id !== after.current.id ||
    before.revision !== after.revision
  )
    throw new Error('The queue changed. Try again.');
}

// Acknowledged commands can be no-ops if another device has already changed the queue.
export function verifyQueueEdit(
  before: QueueView,
  after: QueueView,
  edit: QueueEdit,
  expires: number
): QueueReference | undefined {
  const entry = after.upcoming.find((item) => item.song.id === edit.song.id);
  const applied =
    edit.operation === 'remove'
      ? !entry
      : edit.operation === 'append'
        ? !!entry
        : entry && after.upcoming[0] === entry;
  if (scope(before) !== scope(after) || before.current.id !== after.current.id || !applied)
    throw new Error('Couldn’t confirm the edit. Check your queue before trying again.');
  if (entry) return { scope: scope(after), itemId: entry.id, songId: entry.song.id, expires };
}
