import type { Song } from '@/types/song';
import { api } from '@/utils/hooks/useApi';
import { useQuery } from '@tanstack/react-query';

interface Activity {
  song: Song | null;
  room: { id: string; name: string; members: number } | null;
}

/** Looked at again this often while a chat is open: the server only knows what's on now. */
const REFRESH_MS = 60_000;

/**
 * What someone you chat with is playing right now, if they share it (server: listeningNowOf).
 * Asked only while `enabled`: their chat on screen, with them online.
 */
export const useListeningNow = (userId: number | null | undefined, enabled: boolean) =>
  useQuery({
    queryKey: ['music', 'friend-now', userId],
    queryFn: async () => {
      const { data } = await api.get<{ data: { activity: Activity | null } }>(
        `/api/music/friends/${userId}/now`
      );
      return data.data.activity;
    },
    enabled: enabled && userId != null,
    refetchInterval: REFRESH_MS,
    staleTime: REFRESH_MS / 2,
  }).data ?? null;

/** "Listening to Kesariya", "In Asha's room · Kesariya": one line for a header. */
export const listeningLine = (activity: Activity | null): string | null => {
  if (!activity) return null;
  const song = activity.song?.name;
  if (activity.room)
    return song ? `In ${activity.room.name} · ${song}` : `In ${activity.room.name}`;
  return song ? `Listening to ${song}` : null;
};
