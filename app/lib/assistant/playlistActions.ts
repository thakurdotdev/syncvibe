import type { Socket } from 'socket.io-client';
import { api } from '@/utils/hooks/useApi';
import { ensureHttpsForSongUrls } from '@/utils/getHttpsUrls';
import { usePlayerStore } from '@/stores/playerStore';
import { sessionState } from '@/stores/playerSessionStore';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { sendRoomCommand } from '@/stores/groupMusic/roomProtocol';
import { editSharedQueue, playSharedPlaylist } from '@/lib/player';
import type { Song } from '@/types/song';
import { deviceCommand, destinationDevice } from './devices';
import { play } from './actions';
import {
  matchPlaylists,
  rankPlaylists,
  playlistTracks,
  type LibraryPlaylist,
  type PlaylistRequest,
  type PlaylistChoice,
} from './playlists';

function roomScope() {
  const room = useGroupSessionStore.getState();
  const id = room.currentGroup?.id;
  if (room.isRejoining || !!id !== (usePlayerStore.getState().activePlayerMode === 'group'))
    throw new Error('Wait for the player to finish syncing.');
  return id;
}

export async function findPlaylist(
  request: PlaylistRequest,
  signal: AbortSignal
): Promise<PlaylistChoice> {
  const roomId = roomScope();
  if (roomId && request.action !== 'queue')
    throw new Error('Leave the room or add the playlist to the room queue.');
  let destinationId: string | undefined;
  if (request.destination) {
    const session = sessionState();
    const target = deviceCommand('play ' + request.destination, session.devices);
    if (!target || target === 'invalid') throw new Error('Use a connected device name.');
    destinationId = destinationDevice(target, session).deviceId;
  }
  const { data } = await api.get<{ data: LibraryPlaylist[] }>('/api/playlist/get', {
    signal,
    timeout: 7000,
  });
  const matches = matchPlaylists(request, data.data);
  if (!matches.length)
    throw new Error('No matching saved playlist. Check the name in your library.');
  const choice = { kind: 'playlist_choice' as const, request, matches, roomId, destinationId };
  if (matches.length === 1) return choice;
  const history = await api
    .get<{ data: { songs: Song[] } }>('/api/music/latestHistory', {
      params: { limit: 30 },
      signal,
      timeout: 800,
    })
    .catch(() => null);
  if (history) choice.matches = rankPlaylists(matches, history.data.data.songs);
  return choice;
}

export async function startPlaylist(
  choice: PlaylistChoice,
  id: number,
  userId: number | string,
  signal: AbortSignal,
  socket: Socket | null | undefined
) {
  const selected = choice.matches.find((item) => item.id === id);
  if (!selected) throw new Error('Choose a saved playlist.');
  const { request, roomId, destinationId } = choice;
  const { data } = await api.get<{
    data: { id: number; userId: number; name: string; songs: { songData: Song }[] };
  }>('/api/playlist/details', { params: { id }, signal, timeout: 10000 });
  const playlist = data.data;
  if (signal.aborted) return;
  if (
    playlist.id !== id ||
    String(playlist.userId) !== String(userId) ||
    playlist.name !== selected.name
  )
    throw new Error('The playlist changed. Ask again.');
  if (roomScope() !== roomId) throw new Error('The room changed. Check your player.');
  const tracks = playlistTracks(playlist.songs, request.action === 'shuffle').map(
    ensureHttpsForSongUrls
  );
  const session = sessionState();
  if (roomId) {
    const reply = await sendRoomCommand(socket, roomId, 'add-many', { songs: tracks.slice(0, 50) });
    if (!reply.ok) throw new Error(reply.error);
    return {
      completed: reply.addedCount === tracks.length && !reply.requestedCount,
      message:
        (reply.requestedCount ? 'Requested ' : 'Queued ') +
        (reply.requestedCount ?? reply.addedCount ?? 0) +
        ' of ' +
        tracks.length +
        ' from ' +
        playlist.name,
    };
  }
  if (session.sync.state === 'syncing' || (!session.live && session.lostRemote))
    throw new Error('Reconnect to your player first.');
  const player = usePlayerStore.getState();
  const songs = session.live ? tracks.slice(0, 200) : tracks;
  if (request.action === 'queue') {
    if (!player.currentSong) throw new Error('Play a song first or ask to play this playlist.');
    const queued = new Set(player.playlist.map((song) => song.id));
    const fresh = tracks
      .filter((song) => !queued.has(song.id))
      .slice(0, session.live ? 200 : tracks.length);
    if (!fresh.length) return { completed: false, message: 'Already queued · ' + playlist.name };
    if (session.live) await editSharedQueue({ type: 'add', songs: fresh, next: false });
    else player.addToQueue(fresh);
    const updated = new Set(usePlayerStore.getState().playlist.map((song) => song.id));
    const added = fresh.filter((song) => updated.has(song.id)).length;
    if (!added) throw new Error('Couldn’t verify the queue. Check your player.');
    return {
      completed: added === tracks.length,
      message: 'Queued ' + added + ' of ' + tracks.length + ' from ' + playlist.name,
    };
  }
  if (
    destinationId &&
    (!session.live || !session.devices.some((d) => d.deviceId === destinationId))
  )
    throw new Error('The selected device disconnected.');
  if (session.live) await playSharedPlaylist(songs, destinationId);
  else play(songs);
  return {
    songs,
    message:
      playlist.name +
      ' · ' +
      (songs.length < tracks.length
        ? 'First ' + songs.length + ' of ' + tracks.length
        : songs.length + (songs.length === 1 ? ' song' : ' songs')),
  };
}
