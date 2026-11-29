import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useProfile } from '@/Context/Context';
import { useSocket } from '@/Context/ChatContext';
import { openStartRoom } from '@/lib/roomSeed';
import { paths } from '@/lib/paths';
import { useGroupInviteStore } from '@/stores/groupMusic/inviteStore';
import { useGroupSessionStore } from '@/stores/groupMusic/sessionStore';

/**
 * "Listen together" from a chat. In a room already, the other person is invited to it. If not,
 * the create form opens named for the two of you, with your music on, and they're invited the
 * moment the room exists (GroupMusicContext, group-created). The app has the same in
 * app/hooks/useListenTogether.ts.
 */
export const useListenTogether = () => {
  const { socket } = useSocket() ?? {};
  const { user } = useProfile() ?? {};
  const navigate = useNavigate();

  return useCallback(
    (peer) => {
      if (!user) return;
      if (!socket?.connected) {
        toast.error("You're offline. Try again in a moment.");
        return;
      }
      const theirs = peer.name?.trim().split(/\s+/)[0] || peer.name;
      const { currentGroup, groupMembers } = useGroupSessionStore.getState();
      const openRoom = { label: 'Open', onClick: () => navigate(paths.rooms) };

      if (currentGroup) {
        if (groupMembers.some((member) => String(member.userId) === String(peer.userid))) {
          toast(`${theirs} is already in ${currentGroup.name}`, { action: openRoom });
          return;
        }
        useGroupInviteStore.getState().sendInvite(socket, user, currentGroup, peer.userid);
        toast.success(`Invited ${theirs} to ${currentGroup.name}`, { action: openRoom });
        return;
      }

      const mine = String(user.name || '')
        .trim()
        .split(/\s+/)[0];
      useGroupInviteStore.getState().setInviteOnCreate({ userId: peer.userid, name: theirs });
      openStartRoom(user.name, mine ? `${mine} & ${theirs}` : undefined);
      navigate(paths.rooms);
    },
    [socket, user, navigate]
  );
};
