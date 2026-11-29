import { getDeviceId } from '@/utils/deviceId';
import { router } from 'expo-router';
import { create } from 'zustand';
import { ROOM_PROTOCOL } from './roomProtocol';
import { useShallow } from 'zustand/react/shallow';

interface InviteData {
  groupId: string;
  groupName: string;
  inviterName: string;
  inviterPic: string;
  inviterId: number;
}

/** Someone to invite as soon as the room being created exists: "Listen together" from a chat. */
interface InviteOnCreate {
  userId: number;
  name: string;
  at: number;
}

/** A create form left open this long, then used for another room, no longer means this invite. */
const INVITE_ON_CREATE_MS = 10 * 60_000;

interface GroupInviteState {
  pendingInvite: InviteData | null;
  inviteOnCreate: InviteOnCreate | null;
  /** Set to open the room's People tab with the invite search focused; the room clears it. */
  inviteFocusPending: boolean;
}

interface GroupInviteActions {
  acceptInvite: (socket: any, user: any, invite: InviteData) => void;
  declineInvite: (socket: any, invite: InviteData) => void;
  sendInvite: (socket: any, user: any, currentGroup: any, inviteeUserId: number) => void;
  requestInviteFocus: () => void;
  /** Invites this person once the room now being created is made. */
  setInviteOnCreate: (invitee: { userId: number; name: string }) => void;
  /** Who to invite into the room just made, if anyone; asked once. */
  takeInviteOnCreate: () => { userId: number; name: string } | null;
  reset: () => void;
}

type GroupInviteStore = GroupInviteState & GroupInviteActions;

const initialState: GroupInviteState = {
  pendingInvite: null,
  inviteOnCreate: null,
  inviteFocusPending: false,
};

export const useGroupInviteStore = create<GroupInviteStore>()((set, get) => ({
  ...initialState,

  acceptInvite: (socket, user, invite) => {
    if (!socket || !user) return;
    void getDeviceId().then((deviceId) => {
      socket.emit('accept-group-invite', {
        groupId: invite.groupId,
        userId: user.userid,
        userName: user.name,
        profilePic: user.profilepic,
        inviterId: invite.inviterId,
        deviceId,
        protocol: ROOM_PROTOCOL,
      });
    });
    set({ pendingInvite: null });
    router.push('/(tabs)/group-music');
  },

  declineInvite: (socket, invite) => {
    if (!socket) return;
    socket.emit('decline-group-invite', {
      groupId: invite.groupId,
      inviterId: invite.inviterId,
    });
    set({ pendingInvite: null });
  },

  sendInvite: (socket, user, currentGroup, inviteeUserId) => {
    if (!socket || !currentGroup || !user) return;
    socket.emit('send-group-invite', {
      groupId: currentGroup.id,
      inviteeUserId,
      inviterName: user.name,
      inviterPic: user.profilepic,
    });
  },

  requestInviteFocus: () => set({ inviteFocusPending: true }),

  setInviteOnCreate: (invitee) => set({ inviteOnCreate: { ...invitee, at: Date.now() } }),

  takeInviteOnCreate: () => {
    const pending = get().inviteOnCreate;
    set({ inviteOnCreate: null });
    return pending && Date.now() - pending.at < INVITE_ON_CREATE_MS ? pending : null;
  },

  reset: () => set({ ...initialState }),
}));

export const useGroupInvite = () =>
  useGroupInviteStore(
    useShallow((s) => ({
      pendingInvite: s.pendingInvite,
    }))
  );
