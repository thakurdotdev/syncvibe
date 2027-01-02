import TrackPlayer from '@rntp/player';
import { changeDeviceVolume, remoteProgress, seekPlayer } from '@/lib/player';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { usePlayerStore } from '@/stores/playerStore';
import { remoteDeviceOf, sessionState } from '@/stores/playerSessionStore';
import { api } from '@/utils/hooks/useApi';
import type { Song } from '@/types/song';
import type { LibraryPlaylist } from './playlists';
import type { Music } from './actions';

export type PlaylistEdit = {
  kind: 'playlist_edit';
  action: 'add' | 'remove';
  name: string;
  title?: string;
};
export type ChangeReview = {
  kind: 'change';
  label: string;
  button: string;
  apply: (signal: AbortSignal) => Promise<string>;
};
export type PlayerAdjustment =
  | { kind: 'volume'; percent: number }
  | { kind: 'seek'; mode: 'back' | 'forward' | 'absolute'; seconds: number };

export function runtimeContext(selection?: Music) {
  const room = useGroupSessionStore.getState();
  const player = usePlayerStore.getState();
  const session = sessionState();
  const personal = player.playlist;
  const index = personal.findIndex((s) => s.id === player.currentSong?.id);
  const queue = room.currentGroup
    ? room.queue.slice(0, 16).map((q) => q.song)
    : index < 0
      ? []
      : personal.slice(index, index + 16);
  return {
    previous: selection && {
      preview: !!selection.preview,
      count: selection.songs.length,
      mood: selection.filters.mood,
      language: selection.filters.language,
    },
    offset: new Date().getTimezoneOffset(),
    queue: queue.slice(0, 16).map((s, i) => (i === 0 ? 'Playing' : String(i)) + ': ' + s.name),
    devices: session.devices
      .slice(0, 10)
      .map((d) =>
        [
          d.name,
          d.mobile ? 'mobile' : 'computer',
          d.deviceId === session.deviceId ? 'here' : '',
          d.deviceId === session.playback?.active?.deviceId ? 'active' : '',
        ]
          .filter(Boolean)
          .join(' · ')
      ),
    selection: selection?.songs.slice(0, 10).map((s) => s.name),
    room: room.currentGroup
      ? [room.currentGroup.name, ...room.groupMembers.slice(0, 12).map((g) => g.userName)]
      : [],
  };
}

export async function adjustPlayer(action: PlayerAdjustment, active: () => boolean) {
  const player = usePlayerStore.getState();
  if (player.activePlayerMode === 'group' || !player.currentSong || sessionState().lostRemote)
    throw new Error('Start personal playback first.');
  if (action.kind === 'volume') {
    if (remoteDeviceOf(sessionState()))
      throw new Error('Volume can only be adjusted on this phone.');
    if (!Number.isInteger(action.percent) || action.percent < 0 || action.percent > 100)
      throw new Error('Choose a volume from 0 to 100 percent.');
    await changeDeviceVolume(sessionState().deviceId, action.percent / 100);
    if (Math.round(TrackPlayer.getVolume() * 100) !== action.percent)
      throw new Error('Couldn’t confirm the volume.');
    return 'Player volume · ' + action.percent + '%';
  }
  const progress = () => remoteProgress() ?? TrackPlayer.getProgress();
  const { position, duration } = progress();
  const target =
    action.mode === 'absolute'
      ? action.seconds
      : position + (action.mode === 'back' ? -1 : 1) * action.seconds;
  if (!Number.isFinite(target) || target < 0 || target >= duration || !(duration > 0))
    throw new Error('That position is outside the song.');
  seekPlayer(target);
  for (let i = 0; i < 12 && active(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    if (usePlayerStore.getState().currentSong?.id !== player.currentSong.id) break;
    if (Math.abs(progress().position - target) < 2) return 'At ' + Math.round(target) + ' seconds';
  }
  throw new Error('Couldn’t confirm the new position.');
}

const key = (text: string) => text.normalize('NFKC').trim().toLowerCase();
export async function reviewPlaylistEdit(
  edit: PlaylistEdit,
  signal: AbortSignal
): Promise<ChangeReview> {
  const player = usePlayerStore.getState();
  const current =
    player.activePlayerMode === 'group'
      ? useGroupSessionStore.getState().currentItem?.song
      : player.currentSong;
  const { data } = await api.get<{ data: LibraryPlaylist[] }>('/api/playlist/get', {
    signal,
    timeout: 7000,
  });
  const matches = data.data.filter((p) => key(p.name) === key(edit.name));
  if (matches.length !== 1) throw new Error('Use a unique, exact playlist name.');
  const playlist = matches[0]!;
  const details = async (check: AbortSignal) => {
    const { data } = await api.get<{ data: { name: string; songs: { songData: Song }[] } }>(
      '/api/playlist/details',
      { params: { id: playlist.id }, signal: check, timeout: 7000 }
    );
    if (data.data.name !== playlist.name) throw new Error('Playlist changed. Ask again.');
    return data.data.songs.map((row) => row.songData).filter((s) => s?.id);
  };
  const add = edit.action === 'add';
  let song = current;
  if (edit.title) {
    const title = key(edit.title);
    const songs = add
      ? (
          await api.post<{ data: { songs: Song[] } }>(
            '/api/assistant/search',
            { q: edit.title, limit: 30 },
            { signal, timeout: 7000 }
          )
        ).data.data.songs
      : await details(signal);
    const exact = songs.filter((s) => key(s.name || s.title || '') === title);
    if (exact.length !== 1) throw new Error('Choose an exact song by playing it first.');
    song = exact[0];
  }
  if (!song?.id) throw new Error('Play a song first or include its title.');
  const chosen = song;
  return {
    kind: 'change',
    label: chosen.name + (add ? ' → ' : ' from ') + playlist.name,
    button: add ? 'Add to playlist' : 'Remove from playlist',
    apply: async (check) => {
      const existing = await details(check);
      if (existing.some((s) => s.id === chosen.id) === add)
        throw new Error(add ? 'Already in this playlist.' : 'Song not in this playlist.');
      const reply = await api.post(
        '/api/playlist/' + (add ? 'add-song' : 'remove-song'),
        { playlistId: playlist.id, songId: chosen.id, ...(add ? { songData: chosen } : {}) },
        { signal: check, timeout: 8000 }
      );
      if (add ? reply.status !== 201 : reply.data.removed !== 1)
        throw new Error('Check your playlist before trying again.');
      const beforeRefresh = usePlayerStore.getState().userPlaylist;
      void api
        .get('/api/playlist/get', { signal: check, timeout: 7000 })
        .then(({ data }) => {
          if (!check.aborted && usePlayerStore.getState().userPlaylist === beforeRefresh)
            usePlayerStore.getState().setUserPlaylist(data.data);
        })
        .catch(() => {});
      return (add ? 'Added to ' : 'Removed from ') + playlist.name;
    },
  };
}

// Prepare only device data while speech is unfinished. Rebuild if any source changed.
export function prepareContext(selection?: Music) {
  const room = useGroupSessionStore.getState();
  const player = usePlayerStore.getState();
  const session = sessionState();
  const context = runtimeContext(selection);
  return (current?: Music) => {
    const latest = usePlayerStore.getState();
    const latestRoom = useGroupSessionStore.getState();
    const devices = sessionState();
    if (
      selection !== current ||
      latest.playlist !== player.playlist ||
      latest.currentSong !== player.currentSong ||
      latestRoom.currentGroup !== room.currentGroup ||
      latestRoom.queue !== room.queue ||
      latestRoom.groupMembers !== room.groupMembers ||
      devices.devices !== session.devices ||
      devices.playback?.active?.deviceId !== session.playback?.active?.deviceId ||
      devices.deviceId !== session.deviceId
    )
      return undefined;
    return context;
  };
}
