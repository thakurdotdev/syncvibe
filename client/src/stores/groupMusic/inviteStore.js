import { create } from 'zustand';
import { toast } from 'sonner';
import { getDeviceId } from './deviceId';
import { ROOM_PROTOCOL } from './roomProtocol';

/** A create form left open this long, then used for another room, no longer means this invite. */
const INVITE_ON_CREATE_MS = 10 * 60_000;

export const useGroupInviteStore = create((set, get) => ({
  pendingInvite: null,
  isInviteSheetOpen: false,
  /** Someone to invite once the room being created exists: "Listen together" from a chat. */
  inviteOnCreate: null,

  setInviteOnCreate: (invitee) => set({ inviteOnCreate: { ...invitee, at: Date.now() } }),

  /** Who to invite into the room just made, if anyone; asked once. */
  takeInviteOnCreate: () => {
    const pending = get().inviteOnCreate;
    set({ inviteOnCreate: null });
    return pending && Date.now() - pending.at < INVITE_ON_CREATE_MS ? pending : null;
  },

  acceptInvite: (socket, user, invite, navigate) => {
    if (!socket || !user) return;
    socket.emit('accept-group-invite', {
      groupId: invite.groupId,
      userId: user.userid,
      userName: user.name,
      profilePic: user.profilepic,
      inviterId: invite.inviterId,
      deviceId: getDeviceId(),
      protocol: ROOM_PROTOCOL,
    });
    set({ pendingInvite: null });
    navigate('/rooms');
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

  reset: () => {
    set({ pendingInvite: null, isInviteSheetOpen: false, inviteOnCreate: null });
  },
}));
