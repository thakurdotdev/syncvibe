import { useChat } from '@/context/SocketContext';
import { toast } from '@/context/ToastContext';
import { useUser } from '@/context/UserContext';
import { startRoomFromMusic } from '@/lib/roomSeed';
import { useGroupInviteStore } from '@/stores/groupMusic/groupInviteStore';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { router } from 'expo-router';
import { useCallback } from 'react';

const openRoom = () => router.navigate('/(tabs)/group-music');

/**
 * "Listen together" from a chat. In a room already, the other person is invited to it. If not,
 * the create form opens named for the two of you, with your music on, and they're invited the
 * moment the room exists (GroupMusicContext, group-created). The invite reaches them in the app
 * and as a notification.
 */
export const useListenTogether = () => {
  const { socket } = useChat();
  const { user } = useUser();

  return useCallback(
    (peer: { userid: number; name: string }) => {
      if (!user) return;
      if (!socket?.connected) {
        toast("You're offline. Try again in a moment.", { type: 'error' });
        return;
      }
      const theirs = peer.name.trim().split(/\s+/)[0] || peer.name;
      const { currentGroup, groupMembers } = useGroupSessionStore.getState();

      if (currentGroup) {
        if (groupMembers.some((member) => String(member.userId) === String(peer.userid))) {
          toast(`${theirs} is already in ${currentGroup.name}`, {
            action: { label: 'Open', onPress: openRoom },
          });
          return;
        }
        useGroupInviteStore.getState().sendInvite(socket, user, currentGroup, peer.userid);
        toast(`Invited ${theirs} to ${currentGroup.name}`, {
          type: 'success',
          action: { label: 'Open', onPress: openRoom },
        });
        return;
      }

      const mine = String(user.name || '')
        .trim()
        .split(/\s+/)[0];
      useGroupInviteStore.getState().setInviteOnCreate({ userId: peer.userid, name: theirs });
      startRoomFromMusic(user.name, mine ? `${mine} & ${theirs}` : null);
    },
    [socket, user]
  );
};
