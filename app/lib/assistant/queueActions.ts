import type { Socket } from 'socket.io-client';
import type { Song } from '@/types/song';
import { api } from '@/utils/hooks/useApi';
import { ensureHttpsForSongUrls } from '@/utils/getHttpsUrls';
import { editSharedQueue } from '@/lib/player';
import { sessionState } from '@/stores/playerSessionStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { sendRoomCommand } from '@/stores/groupMusic/roomProtocol';
import { selectionLifetime } from './conversation';
import {
  assertSameQueue,
  verifyQueueEdit,
  referencedSong,
  type QueueReference,
  planQueue,
  moveAfterCurrent,
  type QueueCommand,
} from './queue';

function snapshot() {
  const player = usePlayerStore.getState();
  const room = useGroupSessionStore.getState();
  const session = sessionState();
  if (room.isRejoining) throw new Error('Wait for the room to reconnect.');
  if (player.activePlayerMode === 'group') {
    if (!room.currentGroup || !room.currentItem) throw new Error('Start a song in the room first.');
    return {
      source: 'room' as const,
      groupId: room.currentGroup.id,
      current: room.currentItem,
      upcoming: room.upcoming,
      revision: room.queueRev,
    };
  }
  if (room.currentGroup) throw new Error('Wait for the room player to connect.');
  if (!session.live && (session.lostRemote || session.sync.state === 'syncing'))
    throw new Error('Reconnect to your player before editing the queue.');
  const current = player.currentSong;
  if (!current) throw new Error('Play a song first so I can edit the queue.');
  const items = session.live
    ? session.items
    : player.playlist.map((song) => ({ id: song.id, song }));
  const index = items.findIndex((item) => item.song.id === current.id);
  if (index < 0 || (session.live && session.playback?.itemId !== items[index]?.id))
    throw new Error('Wait for the player to finish syncing.');
  return {
    source: session.live ? ('shared' as const) : ('local' as const),
    current: items[index]!,
    upcoming: items.slice(index + 1),
    items,
    revision: session.live ? session.queueRev : player.playlist,
  };
}

export async function updateQueue(
  command: QueueCommand,
  reference: Song | QueueReference | undefined,
  socket: Socket | null | undefined,
  signal: AbortSignal
) {
  const before = snapshot();
  const edit = await planQueue(
    command,
    before.upcoming,
    before.current.song,
    reference && 'scope' in reference ? referencedSong(before, reference) : reference,
    async (q) => {
      const { data } = await api.post<{ data: { songs: Song[] } }>(
        '/api/assistant/search',
        { q, limit: 30 },
        { signal, timeout: 8000 }
      );
      return data.data.songs;
    }
  );
  if (signal.aborted) return;
  const state = snapshot();
  assertSameQueue(before, state);
  const { operation, itemId } = edit;
  const song = ensureHttpsForSongUrls(edit.song);
  if (state.source === 'room') {
    const result = await (operation === 'remove'
      ? sendRoomCommand(socket, state.groupId, 'remove', { itemId })
      : operation === 'move'
        ? sendRoomCommand(socket, state.groupId, 'move', { itemId, toIndex: 0 })
        : sendRoomCommand(socket, state.groupId, operation === 'append' ? 'add' : 'add-next', {
            song,
          }));
    if (!result.ok)
      throw new Error(
        result.code === 'timeout'
          ? 'No reply. Check the room queue before trying again.'
          : result.error
      );
    if (result.requestedCount)
      return {
        pendingApproval: true,
        message: 'Requested ' + song.name + ' for host approval.',
        reference: undefined,
      };
  } else {
    const existing = state.items.find((item) => item.song.id === song.id);
    if (operation === 'append' && existing)
      throw new Error(song.name + ' is already in the queue.');
    if (state.source === 'shared') {
      if (operation === 'remove') await editSharedQueue({ type: 'remove', itemIds: [itemId!] });
      else if (existing)
        await editSharedQueue({
          type: 'reorder',
          itemIds: moveAfterCurrent(state.items, state.current.id, existing.id),
        });
      else await editSharedQueue({ type: 'add', songs: [song], next: operation === 'next' });
    } else {
      const player = usePlayerStore.getState();
      if (operation === 'remove') player.removeFromQueue(song.id);
      else if (operation === 'append') player.addToQueue(song);
      else player.playNext(song);
    }
  }
  if (signal.aborted) return;
  const queued = verifyQueueEdit(state, snapshot(), edit, Date.now() + selectionLifetime);
  const message =
    operation === 'remove'
      ? 'Removed ' + song.name + ' from the queue.'
      : operation === 'append'
        ? 'Added ' + song.name + ' to the queue.'
        : 'Up next · ' + song.name;
  return { message, reference: queued };
}
