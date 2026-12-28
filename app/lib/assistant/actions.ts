import { beginHandoff } from './motion';
import { playNextParams } from '@/api/music';
import { ensureHttpsForSongUrls } from '@/utils/getHttpsUrls';
import { toast } from '@/context/ToastContext';
import type { Delivery } from '@/lib/chat';
import type { Socket } from 'socket.io-client';
import { runtimeContext, type PlayerAdjustment, type PlaylistEdit } from './agentRuntime';
import type { routineCommand } from './routines';
import type { FollowUp } from './conversation';
import * as Crypto from 'expo-crypto';
import axios from 'axios';
import { hostCommand, type HostPlan } from './host';
import type { PlaylistRequest } from './playlists';
import type { destinationDevice } from './devices';
import type { QueueCommand } from './queue';
import type { Refinement } from './conversation';
import type { SavedRoom } from '@/api/rooms';
import { playSharedPlaylist } from '@/lib/player';
import { sessionState } from '@/stores/playerSessionStore';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import {
  hasRecentReply,
  latestRecipient,
  rankRecipients,
  voiceSafeDraft,
  type FollowLists,
} from './recipients';
import { getAccess } from './access';
import { decide, type InputQuality } from './decision';
import { quickMessageCommand, localCommand, privateInput, type LocalCommand } from './commands';
import { api } from '@/utils/hooks/useApi';
import { usePlayerStore } from '@/stores/playerStore';
import type { Song } from '@/types/song';
import type { PersonResult } from '@/queries/useSearch';
import { loadThread, openConversationWith, sendMessage, sendSong } from '@/lib/chat';
import { useChatStore, type Conversation } from '@/stores/chatStore';
import { openConversation } from '@/lib/chatScreen';

export type Music = {
  kind: 'music';
  sourcePlaylistId?: number;
  preview?: boolean;
  familiarSongId?: string;
  playRequested?: boolean;
  sleepMinutes?: number;
  destination?: Parameters<typeof destinationDevice>[0];
  songs: Song[];
  filters: {
    playlist?: string;
    limit: number;
    artists: string[];
    mood?: string;
    themes?: string[];
    excludeThemes?: string[];
    title?: string;
    album?: string;
    likedOnly?: boolean;
    language?: string;
    personal?: boolean;
    mostPlayed?: boolean;
    excludeRecentDays?: number;
  };
};
export type Draft = { kind: 'draft'; people: PersonResult[]; body: string; song?: Song };
type PlayerAction = Extract<LocalCommand, { kind: 'control' | 'timer' }> | { kind: 'now_playing' };
type CreateRoom = { kind: 'create_room'; name?: string; songs: Song[] };
type DraftCommand = Extract<LocalCommand, { kind: 'message' | 'share' }> & { direct?: boolean };
type SavedRooms = { kind: 'saved_rooms'; rooms: Pick<SavedRoom, 'id' | 'name' | 'songCount'>[] };
type MusicReply = { play: boolean; filters?: Partial<Music['filters']>; sleepMinutes?: number };
export type AgentAction =
  | { kind: 'retry' }
  | { kind: 'forget' }
  | { kind: 'save_selection'; name?: string }
  | { kind: 'clarify'; topic: 'repeat' }
  | { kind: 'clarify'; topic: 'playlist'; action: PlaylistRequest['action']; destination?: string }
  | ({ kind: 'clarify'; topic: 'music' } & MusicReply)
  | PlayerAdjustment
  | PlaylistEdit
  | { kind: 'answer'; message: string }
  | { kind: 'routine'; command: NonNullable<ReturnType<typeof routineCommand>> }
  | { kind: 'follow'; command: Extract<FollowUp, { kind: 'refine' | 'replay' }> }
  | { kind: 'library'; request: PlaylistRequest }
  | { kind: 'device'; target: Parameters<typeof destinationDevice>[0] }
  | { kind: 'queue'; command: QueueCommand }
  | { kind: 'context' };
type AgentResult =
  | { kind: 'host_guests'; name: string; names: string[] }
  | AgentAction
  | { kind: 'similar'; play: boolean; limit: number }
  | DraftCommand
  | Music
  | PlayerAction
  | CreateRoom
  | SavedRooms
  | { kind: 'invite' | 'cohost'; person: string };
export type RoomReview =
  | HostPlan
  | CreateRoom
  | SavedRooms
  | { kind: 'invite' | 'cohost'; roomId: string; roomName: string; people: PersonResult[] };
export type Plan = Music | Draft | PlayerAction | RoomReview;

async function findPeople(name: string, userId: number | string, signal: AbortSignal) {
  const { data } = await api.get<{ users: PersonResult[] }>('/api/user/search', {
    params: { name },
    signal,
    timeout: 5000,
  });
  const people = data.users.filter((person) => String(person.userid) !== String(userId));
  if (!people.length) throw new Error('No matching people. Check the name.');
  return people;
}

export async function prepareAgent(
  text: string,
  userId: number | string,
  signal: AbortSignal,
  titles?: string[],
  ownerMode = false,
  selection?: Music,
  musicReply?: MusicReply,
  turn?: {
    id: string;
    socket: Socket | null;
    resolving: () => void;
    context?: ReturnType<typeof runtimeContext>;
  }
): Promise<Plan | AgentAction | DraftCommand> {
  const room = useGroupSessionStore.getState();
  const initialRoom = room.currentGroup?.id;
  const player = usePlayerStore.getState();
  const session = sessionState();
  const socket = turn?.socket?.connected ? turn.socket : undefined;
  const cancel = () => socket?.volatile.emit('assistant:cancel', turn?.id);
  const resolving = (id: unknown) => {
    if (turn && id === turn.id && !signal.aborted) turn.resolving();
  };
  socket?.on('assistant:resolving', resolving);
  signal.addEventListener('abort', cancel);
  const { data } = await api
    .post<AgentResult>(
      '/api/assistant/plan',
      {
        text,
        shareRequest: true,
        planVersion: 4,
        semantic: true,
        turnId: turn?.id,
        socketId: socket?.id,
        musicReply,
        useOwnerContext: ownerMode,
        hasSelection: !!selection,
        canFindSimilar: !!player.currentSong && player.activePlayerMode === 'normal' && !musicReply,
        context: ownerMode ? (turn?.context ?? runtimeContext(selection)) : undefined,
        titleAlternatives: titles,
      },
      { signal, timeout: ownerMode ? 10500 : 8000 }
    )
    .finally(() => {
      socket?.off('assistant:resolving', resolving);
      signal.removeEventListener('abort', cancel);
    });
  // A multi-turn lookup can outlast the song or the queue it described.
  const latestRoom = useGroupSessionStore.getState();
  const latestPlayer = usePlayerStore.getState();
  const latestSession = sessionState();
  const trackChanged =
    initialRoom !== latestRoom.currentGroup?.id ||
    room.currentItem?.id !== latestRoom.currentItem?.id ||
    player.currentSong?.id !== latestPlayer.currentSong?.id ||
    session.playback?.active?.deviceId !== latestSession.playback?.active?.deviceId;
  if (
    data.kind === 'queue' &&
    (trackChanged ||
      room.queueRev !== latestRoom.queueRev ||
      session.queueRev !== latestSession.queueRev ||
      (!session.live && player.playlist !== latestPlayer.playlist))
  )
    throw new Error('The queue changed. Try again.');
  if (
    trackChanged &&
    (data.kind === 'seek' ||
      data.kind === 'share' ||
      data.kind === 'device' ||
      data.kind === 'control' ||
      data.kind === 'volume' ||
      (data.kind === 'playlist_edit' && !data.title))
  )
    throw new Error('Playback changed. Try again.');
  switch (data.kind) {
    case 'retry':
    case 'forget':
      return data;
    case 'host_guests': {
      if (latestRoom.currentGroup)
        throw new Error('Leave your current room before creating another.');
      const guests = await Promise.all(
        data.names.map(async (query) => ({
          query,
          people: await findPeople(query, userId, signal),
        }))
      );
      if (useGroupSessionStore.getState().currentGroup)
        throw new Error('Leave your current room before creating another.');
      return { kind: 'host_room', name: data.name, guests };
    }
    case 'similar': {
      const seed = player.currentSong?.id;
      if (trackChanged || !seed || latestPlayer.activePlayerMode !== 'normal')
        throw new Error('Playback changed. Try again.');
      turn?.resolving();
      const response = await api.get<{ data: Song[] }>(
        '/api/play-next/' + encodeURIComponent(seed),
        { signal, params: { ...playNextParams(), limit: data.limit, steer: 'more' }, timeout: 5000 }
      );
      const now = usePlayerStore.getState();
      if (
        now.currentSong?.id !== seed ||
        now.activePlayerMode !== 'normal' ||
        sessionState().playback?.active?.deviceId !== session.playback?.active?.deviceId
      )
        throw new Error('Playback changed. Try again.');
      const songs = response.data.data.map(ensureHttpsForSongUrls);
      if (!songs.length) throw new Error('No similar recordings found.');
      return {
        kind: 'music',
        filters: { artists: [], limit: data.limit },
        songs,
        preview: !data.play,
      };
    }
    case 'save_selection':
    case 'clarify':
    case 'message':
    case 'share':
    case 'library':
    case 'queue':
    case 'device':
    case 'volume':
    case 'seek':
    case 'answer':
    case 'playlist_edit':
    case 'follow':
    case 'routine':
    case 'context':
      return data;
    case 'saved_rooms': {
      if (!data.rooms.length) throw new Error('No matching saved rooms.');
      return data;
    }
    case 'invite':
    case 'cohost': {
      const { currentGroup, groupMembers } = useGroupSessionStore.getState();
      if (!currentGroup || initialRoom !== currentGroup.id)
        throw new Error('Join a room first, then try again.');
      if (data.kind === 'cohost' && String(currentGroup.createdBy) !== String(userId))
        throw new Error('Only the host can add a co-host.');
      const people =
        data.kind === 'invite'
          ? await findPeople(data.person, userId, signal)
          : groupMembers
              .filter(
                (member) =>
                  String(member.userId) !== String(userId) &&
                  member.userName.toLowerCase().includes(data.person.toLowerCase())
              )
              .map((member) => ({ userid: member.userId, name: member.userName }));
      if (!people.length) throw new Error('No matching listeners in this room.');
      return { kind: data.kind, roomId: currentGroup.id, roomName: currentGroup.name, people };
    }
    case 'create_room':
      if (useGroupSessionStore.getState().currentGroup)
        throw new Error('Leave your current room before creating another.');
      return data;
    case 'music':
    case 'now_playing':
    case 'timer':
    case 'control':
      return data;
    default:
      throw new Error('Unsupported assistant action.');
  }
}

export async function prepareDraft(
  command: DraftCommand,
  userId: number | string,
  signal: AbortSignal
): Promise<Draft> {
  const player = usePlayerStore.getState();
  const song =
    command.kind !== 'share'
      ? null
      : player.activePlayerMode === 'group'
        ? useGroupSessionStore.getState().currentItem?.song
        : player.currentSong;
  if (command.kind === 'share' && !song) throw new Error('Play a song first.');
  const people = await findPeople(command.recipient, userId, signal);
  // Ranking is optional. A slow follow lookup must not block choosing a recipient.
  const { meId, conversations } = useChatStore.getState();
  const chats = String(meId) === String(userId) ? conversations : [];
  const recentIds = new Set(
    chats.filter((c) => !c.blocked && c.lastMessageAt).map((c) => String(c.peer.userid))
  );
  const lists =
    people.filter((person) => !recentIds.has(String(person.userid))).length > 1
      ? await api
          .get<FollowLists>('/api/user/followlist/' + userId, { signal, timeout: 800 })
          .then((r) => r.data)
          .catch(() => undefined)
      : undefined;
  return {
    kind: 'draft',
    people: rankRecipients(people, chats, lists),
    body: command.kind === 'message' ? command.body : '',
    song: song ?? undefined,
  };
}

export async function checkAccess() {
  if (!(await getAccess()).allowed) throw new Error('Assistant access is restricted to admins.');
}

export async function refineMusic(
  previous: Music,
  change: Refinement,
  signal: AbortSignal
): Promise<Music> {
  if (previous.filters.title) throw new Error('Ask for a mix first to change artists or filters.');
  const { data } = await api.post<Pick<Music, 'filters' | 'songs'>>(
    '/api/assistant/refine',
    { filters: previous.filters, change, sourcePlaylistId: previous.sourcePlaylistId },
    { signal, timeout: 9000 }
  );
  if (!data.songs.length)
    throw new Error('No matches with that change. Your previous selection is still available.');
  return {
    kind: 'music',
    sourcePlaylistId: previous.sourcePlaylistId,
    filters: data.filters,
    songs: data.songs,
    preview: previous.preview,
  };
}

export async function prepare(
  text: string,
  useAI: boolean,
  userId: number | string,
  signal: AbortSignal,
  agentEnabled = false,
  titles?: string[]
): Promise<Plan> {
  const host = hostCommand(text);
  if (host) {
    if (!agentEnabled) throw new Error('Enable assistant actions in Settings to host a room.');
    if (host === 'invalid' || privateInput(text))
      throw new Error(
        'Try “Start a Friday Night room, invite Pankaj and Rahul, and play music we all enjoy”.'
      );
    if (useGroupSessionStore.getState().currentGroup)
      throw new Error('Leave your current room first.');
    const guests = await Promise.all(
      host.names.map(async (query) => ({ query, people: await findPeople(query, userId, signal) }))
    );
    return { kind: 'host_room', name: host.name, guests };
  }
  const command = localCommand(text);
  if (command) {
    if (command.kind === 'invalid')
      throw new Error('Try “Play romantic songs” or “Send hi to Pankaj”.');
    if (command.kind === 'control' || command.kind === 'timer') return command;
    return prepareDraft(command, userId, signal);
  }

  const { data } = await api.post<Omit<Music, 'kind'>>(
    '/api/assistant/music',
    { text, useAI, titleAlternatives: titles },
    { signal, timeout: 9000 }
  );
  if (!data.songs.length)
    throw new Error('No matching songs. Try another spelling or fewer filters.');
  return { kind: 'music', ...data };
}

function personalPlayer() {
  const player = usePlayerStore.getState();
  if (player.activePlayerMode === 'group')
    throw new Error('Leave the music room to control personal playback.');
  return player;
}

export function control(action: Extract<Plan, { kind: 'control' }>['action']) {
  const player = personalPlayer();
  if (!player.currentSong) throw new Error('Nothing is playing yet.');
  if (action === 'next') player.handleNextSong();
  else if (action === 'previous') player.handlePrevSong(true);
  else if (player.isPlaying !== (action === 'resume')) player.handlePlayPause();
}

export async function playSelection(music: Music, index = 0, deviceId?: string) {
  const fixedQueue = !!(music.filters.mostPlayed || music.filters.personal);
  if (deviceId || (fixedQueue && sessionState().live))
    return playSharedPlaylist(music.songs, deviceId, { fixedQueue, startIndex: index });
  play(music.songs, index, fixedQueue);
}

export function play(songs: Song[], index = 0, fixedQueue = false) {
  const player = personalPlayer();
  const song = songs[index];
  if (!song) return;
  player.setPlaylist(songs);
  if (fixedQueue) player.setAutoFetchRecommendations(false);
  player.playSong(song);
}

export async function routineMusic(filters: Music['filters'], signal: AbortSignal): Promise<Music> {
  const { data } = await api.post<Pick<Music, 'songs' | 'filters'>>(
    '/api/assistant/routine',
    { filters },
    { signal, timeout: 12000 }
  );
  if (!data.songs.length) throw new Error('No songs matched this routine. Try a different mix.');
  return { kind: 'music', filters: data.filters, songs: data.songs };
}

export async function selectMix(description: string, signal: AbortSignal): Promise<Music> {
  const { data } = await api.post<Pick<Music, 'filters' | 'songs'>>(
    '/api/assistant/mix',
    { description },
    { signal, timeout: 9000 }
  );
  if (!data.songs.length) throw new Error('No songs matched all those filters. Nothing was saved.');
  return { kind: 'music', songs: data.songs, filters: data.filters };
}

export async function save(
  name: string,
  songs: Song[],
  active: () => boolean,
  requestId: string = Crypto.randomUUID(),
  signal?: AbortSignal
) {
  if (!name.trim() || privateInput(name))
    throw new Error('Choose a playlist name without private details.');
  const payload = { name: name.trim(), songs: songs.map((song) => song.id), requestId };
  const send = () =>
    api.post<{ id: number; added: number }>('/api/assistant/playlist', payload, {
      timeout: 7000,
      signal,
    });
  const { data } = await send().catch((error) => {
    if (!active() || !axios.isAxiosError(error) || (error.response && error.response.status < 500))
      throw error;
    return send();
  });
  if (!data?.id || data.added !== songs.length)
    throw new Error('Couldn’t verify the playlist save.');
  if (!active()) return;
  void api
    .get('/api/playlist/get')
    .then(({ data }) => {
      if (data.data) usePlayerStore.getState().setUserPlaylist(data.data);
    })
    .catch(() => {});
}

function deliveryNotice() {
  const account = useChatStore.getState().meId;
  return (status: Delivery) => {
    if (account == null || useChatStore.getState().meId !== account) return;
    if (status === 'queued')
      toast('Waiting for a connection. Your message is queued.', { type: 'info' });
    if (status === 'failed')
      toast('Couldn’t confirm sending. Check the message in chat.', { type: 'error' });
  };
}

export async function tryQuickMessage(
  text: string,
  input: InputQuality,
  userId: number | string,
  signal: AbortSignal,
  active: () => boolean,
  planned?: Extract<LocalCommand, { kind: 'message' }>
) {
  const command = quickMessageCommand(text, planned);
  if (!command || input !== 'strong' || !voiceSafeDraft({ people: [], body: command.body }))
    return false;
  const current = () => {
    const { meId, conversations } = useChatStore.getState();
    return meId === Number(userId) ? latestRecipient(command.recipient, conversations) : null;
  };
  const chat = current();
  if (!chat) return false;
  const matches = (other: Conversation | null) =>
    other?.id === chat.id &&
    other.peer.userid === chat.peer.userid &&
    other.lastMessage?.id === chat.lastMessage?.id;
  // The assistant endpoint checks access and returns only recipient metadata.
  const [response] = await Promise.all([
    api
      .get<{ conversations: Conversation[] }>('/api/assistant/recipients', {
        signal,
        timeout: 3000,
      })
      .catch(() => null),
    useChatStore.getState().threads[chat.id]?.messages.length ? undefined : loadThread(chat.id),
  ]);
  if (!active()) return false;
  const decision = decide(input, {
    kind: 'quickMessage',
    familiar: hasRecentReply(
      chat,
      useChatStore.getState().threads[chat.id]?.messages ?? [],
      Number(userId)
    ),
    verified:
      matches(current()) &&
      !!response &&
      matches(latestRecipient(command.recipient, response.data.conversations)),
  });
  if (decision.mode !== 'execute') return false;

  sendMessage(chat.id, { body: command.body, onTextDelivery: deliveryNotice() });
  beginHandoff({ recipient: chat.peer.name, body: command.body });
  openConversation(chat.id, 'replace');
  return true;
}

export async function deliver(person: PersonResult, draft: Draft, active: () => boolean) {
  if (!draft.song && privateInput(draft.body))
    throw new Error('Keep private details out of assistant messages.');
  const { id, peer, blocked } = await openConversationWith(person.userid);
  if (blocked || String(peer.userid) !== String(person.userid))
    throw new Error('Unable to message this recipient.');
  if (!active()) return;
  if (!useChatStore.getState().threads[id]) await loadThread(id);
  if (!active()) return;
  const onTextDelivery = deliveryNotice();
  if (draft.song) onTextDelivery(await sendSong(id, draft.song));
  else sendMessage(id, { body: draft.body, onTextDelivery });
  if (active()) {
    beginHandoff({ recipient: person.name, body: draft.song?.name || draft.body });
    openConversation(id, 'replace');
  }
}
