import type { Song } from '@/types/song';

export type LibraryPlaylist = {
  id: number;
  name: string;
  createdat: string;
  songCount: number;
  previewSongs?: { name: string }[];
};
export type PlaylistRequest = {
  action: 'play' | 'shuffle' | 'queue';
  name: string;
  destination?: string;
  latest?: boolean;
};
export type PlaylistChoice = {
  kind: 'playlist_choice';
  request: PlaylistRequest;
  matches: LibraryPlaylist[];
  destinationId?: string;
  roomId?: string;
};

const key = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

export function playlistCommand(input: string): PlaylistRequest | 'invalid' | null {
  const text = input
    .trim()
    .replace(/[.!?।]+$/, '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:please|could you|can you) /i, '');
  if (
    !/\bplaylist\b|प्लेलिस्ट/i.test(text) ||
    /^(?:make|create|save|send|share|message|start|open) /i.test(text)
  )
    return null;
  const hindi = text.match(
    /^(?:meri |mera |मेरी )?(.+?) (?:wali |वाली )?(?:playlist|प्लेलिस्ट) (chalao|chala do|bajao|चलाओ|बजाओ|shuffle karo)$/i
  );
  const english = text.match(/^(play|shuffle|queue|add) (?:my |the )?(.+)$/i);
  if (!english && !hindi) return null;
  if (
    /\b(?:not|never|don['’]?t|unless|instead|then|send|remove|delete|invite|share|cancel|save|stop|timer|skip|except|without|nahi|mat)\b|मत|नहीं/iu.test(
      text
    )
  )
    return 'invalid';
  if (hindi)
    return {
      action: hindi[2]!.toLowerCase() === 'shuffle karo' ? 'shuffle' : 'play',
      name: hindi[1]!,
    };
  const verb = english![1]!.toLowerCase();
  const action = verb === 'shuffle' ? 'shuffle' : verb === 'play' ? 'play' : 'queue';
  let body = english![2]!;
  if (action === 'queue') {
    const trimmed = body.replace(/ (?:to|in) (?:my |the )?queue$/i, '');
    if (verb === 'add' && body === trimmed) return 'invalid';
    body = trimmed;
  }
  const suffix = body.match(/\bplaylist (here|there|(?:on|in) .+)$/i);
  const destination = suffix?.[1];
  if (destination) {
    if (action === 'queue') return 'invalid';
    body = body.slice(0, -destination.length - 1);
  }
  if (/^(?:latest|newest|most recent|recently created|last created) playlist$/i.test(body))
    return { action, name: '', latest: true, destination };
  const name =
    body.match(/^(.+) playlist$/i)?.[1] ?? body.match(/^playlist (?:called |named )?(.+)$/i)?.[1];
  if (!name || !key(name) || /\b(?:and play|and add|queue|playlist|or|if)\b/i.test(name))
    return 'invalid';
  return { action, name, destination };
}

// Edit distance one, including swapped adjacent letters. Never guess short names or numbers.
function close(a: string, b: string) {
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1 || /\p{N}/u.test(a + b))
    return false;
  if (a.length < b.length) return close(b, a);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i + 1) === b.slice(i);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}

export function matchPlaylists(request: PlaylistRequest, library: LibraryPlaylist[]) {
  if (request.latest) {
    const latest = Math.max(...library.map((p) => Date.parse(p.createdat)).filter(Number.isFinite));
    return library.filter((p) => Date.parse(p.createdat) === latest);
  }
  const name = key(request.name);
  if (!name) return [];
  const exact = library.filter((p) => key(p.name) === name);
  if (exact.length) return exact;
  const partial = library.filter((p) => (' ' + key(p.name) + ' ').includes(' ' + name + ' '));
  if (partial.length) return partial;
  return library.filter((p) => close(name, key(p.name)));
}

// History orders choices only. It never breaks a tie on the listener's behalf.
export function rankPlaylists(matches: LibraryPlaylist[], recent: Song[]) {
  const titles = new Set(recent.map((s) => key(s.name || s.title || '')));
  const score = (p: LibraryPlaylist) =>
    p.previewSongs?.filter((s) => titles.has(key(s.name))).length ?? 0;
  return [...matches].sort((a, b) => score(b) - score(a));
}

export function playlistTracks(
  rows: { songData?: Song | null }[],
  shuffle: boolean,
  random = Math.random
) {
  const songs: Song[] = [];
  const seen = new Set<string>();
  for (const { songData: song } of rows) {
    if (!song?.id || seen.has(song.id) || !song.download_url?.some((url) => url.link)) continue;
    songs.push(song);
    seen.add(song.id);
  }
  if (!songs.length) throw new Error('This playlist has no playable songs.');
  if (shuffle)
    for (let i = songs.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [songs[i], songs[j]] = [songs[j]!, songs[i]!];
    }
  return songs;
}
