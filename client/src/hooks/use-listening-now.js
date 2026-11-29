import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { songName } from '@/lib/chatSongs';

/** Looked at again this often while a chat is open: the server only knows what's on now. */
const REFRESH_MS = 60_000;

/**
 * What someone you chat with is playing right now, if they share it (server: listeningNowOf),
 * as one line for the chat's header. Asked only while `enabled`. The app has the same in
 * app/hooks/useListeningNow.ts.
 */
export const useListeningNow = (userId, enabled) => {
  const { data } = useQuery({
    queryKey: ['music', 'friend-now', userId],
    queryFn: async () => {
      const { data: body } = await axios.get(
        `${import.meta.env.VITE_API_URL}/api/music/friends/${userId}/now`,
        { withCredentials: true }
      );
      return body.data.activity;
    },
    enabled: Boolean(enabled && userId != null),
    refetchInterval: REFRESH_MS,
    staleTime: REFRESH_MS / 2,
  });
  if (!data) return null;
  const song = data.song ? songName(data.song) : null;
  if (data.room) return song ? `In ${data.room.name} · ${song}` : `In ${data.room.name}`;
  return song ? `Listening to ${song}` : null;
};
