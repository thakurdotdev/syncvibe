import { rankRecipients, type FollowLists } from './recipients';
import { getAccess } from './access';
import { localCommand, type LocalCommand } from './commands';
import { api } from '@/utils/hooks/useApi';
import { usePlayerStore } from '@/stores/playerStore';
import type { Song } from '@/types/song';
import type { PersonResult } from '@/queries/useSearch';
import { loadThread, openConversationWith, sendMessage, sendSong } from '@/lib/chat';
import { useChatStore } from '@/stores/chatStore';
import { openConversation } from '@/lib/chatScreen';

export type Music = {
  kind: 'music';
  songs: Song[];
  filters: { playlist?: string; limit: number; artists: string[]; mood?: string; title?: string };
};
export type Draft = { kind: 'draft'; people: PersonResult[]; body: string; song?: Song };
export type Plan = Music | Draft | Extract<LocalCommand, { kind: 'control' | 'timer' }>;

export async function checkAccess() {
  if (!(await getAccess()).allowed) throw new Error('Assistant access is restricted to admins.');
}

export async function prepare(
  text: string,
  useAI: boolean,
  userId: number | string
): Promise<Plan> {
  const command = localCommand(text);
  if (command) {
    if (command.kind === 'invalid')
      throw new Error('Try “Play romantic songs” or “Send hi to Pankaj”.');
    if (command.kind === 'control' || command.kind === 'timer') return command;
    const song = command.kind === 'share' ? usePlayerStore.getState().currentSong : null;
    if (command.kind === 'share' && !song) throw new Error('Play a song first.');
    const { data } = await api.get<{ users: PersonResult[] }>('/api/user/search', {
      params: { name: command.recipient },
    });
    const people = data.users.filter((person) => String(person.userid) !== String(userId));
    if (!people.length) throw new Error('No matching people. Check the name.');
    // Ranking is optional. A slow follow lookup must not block choosing a recipient.
    const lists =
      people.length > 1
        ? await api
            .get<FollowLists>('/api/user/followlist/' + userId, { timeout: 1200 })
            .then((r) => r.data)
            .catch(() => undefined)
        : undefined;
    const { meId, conversations } = useChatStore.getState();
    return {
      kind: 'draft',
      people: rankRecipients(people, String(meId) === String(userId) ? conversations : [], lists),
      body: command.kind === 'message' ? command.body : '',
      song: song ?? undefined,
    };
  }
  const { data } = await api.post<Omit<Music, 'kind'>>('/api/assistant/music', { text, useAI });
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

export function play(songs: Song[]) {
  const player = personalPlayer();
  player.setPlaylist(songs);
  player.playSong(songs[0]!);
}

export async function save(name: string, songs: Song[]) {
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
