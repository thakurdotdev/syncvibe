import type { SavedRoom } from '@/api/rooms';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { rankRecipients, type FollowLists } from './recipients';
import { getAccess } from './access';
import { localCommand, privateInput, type LocalCommand } from './commands';
import { api } from '@/utils/hooks/useApi';
import { usePlayerStore } from '@/stores/playerStore';
import type { Song } from '@/types/song';
import type { PersonResult } from '@/queries/useSearch';
import { loadThread, openConversationWith, sendMessage, sendSong } from '@/lib/chat';
import { useChatStore } from '@/stores/chatStore';
import { openConversation } from '@/lib/chatScreen';

export type Music = {
  kind: 'music';
  preview?: boolean;
  songs: Song[];
  filters: { playlist?: string; limit: number; artists: string[]; mood?: string; title?: string };
};
export type Draft = { kind: 'draft'; people: PersonResult[]; body: string; song?: Song };
type PlayerAction = Extract<LocalCommand, { kind: 'control' | 'timer' }> | { kind: 'now_playing' };
type CreateRoom = { kind: 'create_room'; name?: string; songs: Song[] };
type DraftCommand = Extract<LocalCommand, { kind: 'message' | 'share' }>;
type SavedRooms = { kind: 'saved_rooms'; rooms: Pick<SavedRoom, 'id' | 'name' | 'songCount'>[] };
type AgentResult =
  | DraftCommand
  | Music
  | PlayerAction
  | CreateRoom
  | SavedRooms
  | { kind: 'invite' | 'cohost'; person: string };
export type RoomReview =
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

async function prepareAgent(
  text: string,
  userId: number | string,
  signal: AbortSignal
): Promise<Plan> {
  const initialRoom = useGroupSessionStore.getState().currentGroup?.id;
  const { data } = await api.post<AgentResult>(
    '/api/assistant/plan',
    { text, shareRequest: true },
    { signal, timeout: 9500 }
  );
  switch (data.kind) {
    case 'message':
    case 'share':
      return prepareDraft(data, userId, signal);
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

async function prepareDraft(
  command: DraftCommand,
  userId: number | string,
  signal: AbortSignal
): Promise<Draft> {
  const song = command.kind === 'share' ? usePlayerStore.getState().currentSong : null;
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

export async function prepare(
  text: string,
  useAI: boolean,
  userId: number | string,
  signal: AbortSignal,
  agentEnabled = false
): Promise<Plan> {
  const command = localCommand(text, agentEnabled);
  if (command) {
    if (command.kind === 'invalid')
      throw new Error('Try “Play romantic songs” or “Send hi to Pankaj”.');
    if (command.kind === 'control' || command.kind === 'timer') return command;
    return prepareDraft(command, userId, signal);
  }
  if (agentEnabled) return prepareAgent(text, userId, signal);
  const { data } = await api.post<Omit<Music, 'kind'>>(
    '/api/assistant/music',
    { text, useAI },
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

export function play(songs: Song[], index = 0) {
  const player = personalPlayer();
  const song = songs[index];
  if (!song) return;
  player.setPlaylist(songs);
  player.playSong(song);
}

export async function save(name: string, songs: Song[]) {
  if (!name.trim() || privateInput(name))
    throw new Error('Choose a playlist name without private details.');
  await api.post('/api/playlist/create', {
    name: name.trim(),
    songs: songs.map((song) => song.id),
  });
  void api
    .get('/api/playlist/get')
    .then(({ data }) => {
      if (data.data) usePlayerStore.getState().setUserPlaylist(data.data);
    })
    .catch(() => {});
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
  if (draft.song) await sendSong(id, draft.song);
  else sendMessage(id, { body: draft.body });
  if (active()) openConversation(id);
}
