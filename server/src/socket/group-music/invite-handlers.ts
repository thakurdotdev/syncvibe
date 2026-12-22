import { cancelRemoval, claimRoomDevice, enterRoom, markMemberPresent } from './presence';
import QRCode from 'qrcode';
import { Op } from 'sequelize';
import type { Server, Socket } from 'socket.io';
import { getUserPlanLimits } from '@/services/entitlement.service';
import { GroupInvite, SavedRoom, User } from '@/models/index';
import {
  allRoomsOf,
  canManage,
  findMember,
  isHost,
  musicGroups,
  generateGroupId,
  createGroupState,
  roomOf,
  trackUserGroup,
  untrackUserGroup,
  removeGroup,
} from './state';
import { joinPayloadOf, publicGroupOf } from './broadcast';
import { tellFormerMembers, tellMyRooms } from './devices';
import { forgetFormer, formerOf, noteDeparture, settleRequest } from './former';
import { handleMemberGone, metaChanged, transferHost } from './host';
import { INVITE_TTL_MS, noteInvite, settleInvite } from './invites';
import { touchRoom } from './room-store';
import { hostRequest } from '@/features/assistant/services/host.logic';
import { openingSong } from '@/features/assistant/services/host.service';
import { accessFor } from '@/features/assistant/services/access.service';
import { refreshMix, seedRoom, startSeededRoom, type RoomSeed } from './engine';
import { effects } from './effects';
import { applySavedSettings } from './saved-room';
import { sendPushNotification } from '../notification';
import { blockBetween } from '@/features/chat/services/block.service';
import { recordRoomInvite } from '@/features/chat/services/message.service';
import { moderateText } from '@/utils/moderation';
import type { SocketIdentity } from '../auth';
import { createRateLimiter } from '@/utils/rate-limiter';
import { fitsSongLimit } from '@/utils/song-size';

interface CreateGroupSocketData {
  deviceId?: string;
  /** 2 for devices on the current sync protocol. Older versions don't send it. */
  protocol?: number;
  name: string;
  createdBy: string | number;
  userName: string;
  profilePic?: string;
  /** Start with what the creator was listening to. Versions before 1.17 don't send it. */
  seed?: unknown;
  /** Open a kept room (saved_rooms) again: its name, setup, co-hosts and last queue. */
  savedRoomId?: number;
}

interface JoinGroupSocketData {
  deviceId?: string;
  /** 2 for devices on the current sync protocol. Older versions don't send it. */
  protocol?: number;
  groupId: string;
  userId: string | number;
  userName: string;
  profilePic?: string;
}

interface SendInviteSocketData {
  groupId: string;
  inviteeUserId: string | number;
  inviterName?: string;
  inviterPic?: string;
}

interface AcceptInviteSocketData extends JoinGroupSocketData {
  inviterId?: string | number;
}

/** Rooms hold at most this many songs on any plan, so a longer queue isn't worth reading. */
const MAX_SEED_SONGS = 50;

const isSongObject = (song: unknown): song is Record<string, unknown> =>
  typeof song === 'object' && song !== null && !Array.isArray(song) && fitsSongLimit(song);

const MAX_ROOM_NAME_LENGTH = 100;

const roomNameOf = (value: unknown): string =>
  (typeof value === 'string' && value.slice(0, MAX_ROOM_NAME_LENGTH)) || 'Music room';

const allowCreate = createRateLimiter({ limit: 10, windowMs: 10 * 60 * 1000 });
/** Each invite is a push notification on someone's phone. */
const allowInvite = createRateLimiter({ limit: 20, windowMs: 60 * 1000 });
/** Room codes are six digits, so only so many wrong ones are answered before it looks like a search. */
const roomMisses = createRateLimiter({ limit: 30, windowMs: 5 * 60 * 1000 });

const seedOf = (value: unknown): RoomSeed | null => {
  const data = value as Partial<RoomSeed> | null | undefined;
  if (!data || !Array.isArray(data.songs)) return null;
  const songs = data.songs.slice(0, MAX_SEED_SONGS).filter(isSongObject);
  if (songs.length === 0) return null;
  return { songs, positionMs: Number(data.positionMs) || 0, playing: data.playing === true };
};

export const setupInviteHandlers = (io: Server, socket: Socket, userId?: string | number): void => {
  /** How a room shows the caller: from their account, not from what the device says. */
  const myProfile = () => {
    const { name, picture } = socket.data.identity as SocketIdentity;
    return { userName: name, profilePic: picture ?? undefined };
  };

  /** The room with this code, if there is one and this caller isn't guessing codes. */
  const findRoom = (groupId: unknown) => {
    const key = String(userId);
    if (roomMisses.isSpent(key)) return undefined;
    const group = typeof groupId === 'string' ? musicGroups.get(groupId) : undefined;
    if (!group) roomMisses(key);
    return group;
  };

  /** Who is asking comes from the connection. A request naming someone else is ignored. */
  const isSelf = (claimed: string | number | undefined) =>
    userId != null && claimed != null && String(claimed) === String(userId);

  /** Someone a host took out of the room stays out until a host invites them back. */
  const wasRemoved = (removedIds: string[], groupId: string) => {
    if (!removedIds.includes(String(userId))) return false;
    socket.emit('join-refused', {
      groupId,
      reason: 'removed',
      message: 'You were removed from this room. Ask a host to invite you back.',
    });
    return true;
  };

  /** Tells the room an invite was answered or taken up, if one was waiting. */
  const endInvite = (groupId: string, inviteeId: string | number | undefined) => {
    const group = musicGroups.get(groupId);
    if (group && inviteeId != null && settleInvite(group, inviteeId)) metaChanged(io, group);
  };

  const alreadyHosting = () => [...socket.rooms].some((room) => room.startsWith('music-group-'));
  const create = async (data: CreateGroupSocketData, guests?: number[]) => {
    if (!isSelf(data?.createdBy)) return;
    const startedAt = Date.now();

    const saved = data.savedRoomId
      ? await SavedRoom.findOne({
          where: { id: Number(data.savedRoomId), ownerId: Number(userId) },
        }).catch(() => null)
      : null;
    if (data.savedRoomId && !saved) {
      socket.emit('error', { message: 'That room is no longer saved' });
      return;
    }
    // Still going from last time (someone stayed): go back into it rather than start another.
    const live = saved?.liveGroupId ? musicGroups.get(saved.liveGroupId) : undefined;
    if (saved && live?.savedRoom?.id === saved.id) {
      join({
        deviceId: data.deviceId,
        protocol: data.protocol,
        groupId: live.id,
        userId: data.createdBy,
        userName: data.userName,
        profilePic: data.profilePic,
      });
      return;
    }

    if (!allowCreate(String(userId))) {
      if (guests) return { error: "You're starting rooms too often. Wait a few minutes." };
      socket.emit('error', { message: "You're starting rooms too often. Wait a few minutes." });
      return;
    }

    let planLimits = null;
    try {
      planLimits = await getUserPlanLimits(data.createdBy);
    } catch (err) {
      console.error('Failed to fetch plan limits:', err);
    }

    if (guests) {
      if (guests.length + 1 > (planLimits?.maxGroupMembers || 2))
        return {
          error:
            'Your room limit is ' + (planLimits?.maxGroupMembers || 2) + ' people including you.',
        };
      const account = await User.findByPk(Number(userId), {
        attributes: ['email', 'verified', 'isDeleted'],
      });
      if (!account || account.isDeleted || !(await accessFor(account)).allowed)
        return { error: 'Assistant access unavailable.' };
      const song = await openingSong(Number(userId), guests);
      if (!song)
        return {
          error: 'Couldn’t prepare this guest list and mix. Check the names and try again.',
        };
      data.seed = { songs: [song], playing: true, positionMs: 0 };
    }
    const roomName = saved?.name ?? roomNameOf(data.name);
    if (!saved && roomName !== 'Music room') {
      const check = await moderateText({ field: 'room name', value: roomName, mode: 'strict' });
      if (!check.allowed) {
        if (guests) return { error: check.message ?? "That room name isn't allowed" };
        socket.emit('error', { message: check.message ?? "That room name isn't allowed" });
        return;
      }
    }
    // Chosen after the waiting above, so two rooms opening together can't take the same code.
    const groupId = generateGroupId();
    const group = createGroupState({
      id: groupId,
      name: roomName,
      createdBy: data.createdBy,
      ...myProfile(),
      planLimits,
    });

    try {
      const qrCodeBuffer = await QRCode.toBuffer(groupId, {
        errorCorrectionLevel: 'H',
        scale: 10,
        color: { dark: '#000000', light: '#FFFFFF' },
      });
      group.qrCode = qrCodeBuffer.toString('base64');

      if (saved) {
        applySavedSettings(group, saved.settings);
        group.coHosts = saved.coHostIds.filter((id) => id !== String(data.createdBy));
        group.savedRoom = {
          id: saved.id,
          ownerId: String(saved.ownerId),
          regulars: saved.regulars,
        };
      }
      // Seeded only now, so the song's clock starts as the room opens rather than before the QR.
      // A kept room picks up its last queue, paused until someone presses play.
      const seed = saved?.queue.length
        ? seedOf({ songs: saved.queue, positionMs: 0, playing: false })
        : seedOf(data.seed);
      // How many of your songs came along, so the device can say if the room's limit left some out.
      const seeded = seed ? { count: seedRoom(group, seed, group.members[0]!) } : undefined;

      if (guests) {
        if (
          Date.now() - startedAt > 15000 ||
          !socket.connected ||
          alreadyHosting() ||
          !seeded?.count
        )
          return { error: 'Room state changed. Check your rooms.' };
        group.assistantMix = true;
      }
      musicGroups.set(groupId, group);
      effects.recordRoomCreated(group);
      touchRoom(group, 'core', 'queue');
      enterRoom(socket, groupId, data.protocol);
      trackUserGroup(data.createdBy, groupId);

      socket.data.deviceId = data.deviceId;
      socket.emit('group-created', {
        ...publicGroupOf(group),
        ...(guests ? { assistantHosted: true } : {}),
        sync: joinPayloadOf(group).sync,
        ...(seeded ? { seeded } : {}),
      });
      tellMyRooms(io, data.createdBy);
      startSeededRoom(io, group);
      // Marks the kept room as live now, so opening it again joins this one.
      if (saved) void effects.saveRoom(group, false);
      return { groupId };
    } catch (err) {
      console.error('QR Code Generation Failed:', err);
      socket.emit('error', { message: 'QR Code generation failed' });
    }
  };
  socket.on('create-music-group', (data: CreateGroupSocketData) => create(data));

  /** Joining on purpose: by code, QR or invite. Takes the room over from your other devices. */
  const join = (data: JoinGroupSocketData): boolean => {
    if (!isSelf(data?.userId)) return false;
    const group = findRoom(data.groupId);
    if (!group) {
      socket.emit('group-not-found');
      return false;
    }

    if (wasRemoved(group.removedIds, data.groupId)) return false;

    const existingMember = group.members.find((m) => String(m.userId) === String(data.userId));
    if (!existingMember && group.members.length >= group.maxMembers) {
      socket.emit('group-full', {
        maxMembers: group.maxMembers,
        message: `Group is full (${group.maxMembers} members max)`,
      });
      return false;
    }

    claimRoomDevice(io, socket, data.groupId, data.userId, data.deviceId, true);
    enterRoom(socket, data.groupId, data.protocol);

    if (!existingMember) {
      group.members.push({ userId: data.userId, ...myProfile() });
      forgetFormer(group, data.userId);
      // Rejoining a room everyone had left: its host is gone, so the first one back takes it.
      if (!findMember(group, group.createdBy)) transferHost(io, group, data.userId);
    }

    trackUserGroup(data.userId, data.groupId);
    markMemberPresent(io, data.groupId, data.userId);
    if (!existingMember) {
      touchRoom(group, 'core');
      refreshMix(io, group);
    }
    endInvite(data.groupId, data.userId);

    // Only to this device: sent to all of a user's devices, it pulled the others' screens and
    // audio into a room their connections weren't in.
    socket.emit('group-joined', joinPayloadOf(group));
    tellMyRooms(io, data.userId);

    if (!existingMember) {
      socket.to(roomOf(data.groupId)).emit('member-joined', {
        userId: data.userId,
        ...myProfile(),
      });
    }
    return true;
  };

  socket.on('join-music-group', (data: JoinGroupSocketData) => {
    join(data);
  });

  socket.on('rejoin-music-group', async (data: JoinGroupSocketData) => {
    if (!isSelf(data?.userId)) return;
    const group = findRoom(data.groupId);

    if (group) {
      if (wasRemoved(group.removedIds, data.groupId)) return;
      if (!claimRoomDevice(io, socket, data.groupId, data.userId, data.deviceId, false)) {
        socket.emit('device-replaced', { groupId: data.groupId });
        return;
      }
      enterRoom(socket, data.groupId, data.protocol);

      const existingMemberIndex = group.members.findIndex(
        (m) => String(m.userId) === String(data.userId)
      );
      if (existingMemberIndex === -1) {
        // Gone long enough to have been counted as leaving, and the room filled up meanwhile.
        if (group.members.length >= group.maxMembers) {
          for (const room of allRoomsOf(data.groupId)) socket.leave(room);
          socket.emit('group-full', {
            maxMembers: group.maxMembers,
            message: `Group is full (${group.maxMembers} members max)`,
          });
          return;
        }
        group.members.push({ userId: data.userId, ...myProfile() });
        forgetFormer(group, data.userId);

        socket.to(roomOf(data.groupId)).emit('member-joined', {
          userId: data.userId,
          ...myProfile(),
        });
      }

      if (String(group.createdBy) === String(data.userId)) {
        try {
          const planLimits = await getUserPlanLimits(data.userId);
          if (planLimits) {
            group.features.realtimeChat = Boolean(planLimits.realtimeChatEnabled);
            group.features.realtimeSync = Boolean(planLimits.realtimeSyncEnabled);
            group.maxMembers = planLimits.maxGroupMembers || group.maxMembers;
            group.settings.maxQueueSize = planLimits.realtimeSyncEnabled
              ? 50
              : group.settings.maxQueueSize;
          }
        } catch (err) {
          console.error('Failed to refresh plan limits on rejoin:', err);
        }
      }

      trackUserGroup(data.userId, data.groupId);
      markMemberPresent(io, data.groupId, data.userId);
      touchRoom(group, 'core');
      endInvite(data.groupId, data.userId);

      if (existingMemberIndex === -1) refreshMix(io, group);
      socket.emit('group-rejoined', joinPayloadOf(group));
      tellMyRooms(io, data.userId);
    } else {
      socket.emit('group-not-found');
    }
  });

  socket.on('leave-group', (data: { groupId: string; userId: string | number }) => {
    if (!isSelf(data?.userId)) return;
    const group = musicGroups.get(data.groupId);

    if (group) {
      const leaving = findMember(group, data.userId);
      if (leaving) noteDeparture(group, leaving);
      group.members = group.members.filter(
        (member) => String(member.userId) !== String(data.userId)
      );
      untrackUserGroup(data.userId, data.groupId);
      cancelRemoval(data.groupId, data.userId);

      // Leaving is for the person, not the device: otherwise their other device would keep
      // getting the room's songs after they'd left.
      io.in(String(data.userId)).socketsLeave(allRoomsOf(data.groupId));
      for (const room of allRoomsOf(data.groupId)) socket.leave(room);
      socket.to(String(data.userId)).emit('left-group', { groupId: data.groupId });

      io.to(roomOf(data.groupId)).emit('member-left', {
        userId: data.userId,
      });
      tellMyRooms(io, data.userId);
      handleMemberGone(io, group, data.userId);
      touchRoom(group, 'core');

      if (group.members.length === 0) {
        removeGroup(data.groupId);
        io.to(roomOf(data.groupId)).emit('group-disbanded');
        tellFormerMembers(io, group);
      }
    }
  });

  const invite = async (data: SendInviteSocketData, batch = false) => {
    const failed = (payload: { error: string }) => {
      if (!batch) socket.emit('invite-error', payload);
    };
    const { groupId, inviteeUserId } = data ?? {};
    const group = musicGroups.get(groupId);

    if (!group) {
      failed({ error: 'Group not found' });
      return;
    }

    const isMember = group.members.some((m) => String(m.userId) === String(userId));
    if (!isMember) {
      failed({ error: 'You are not in this group' });
      return;
    }

    const alreadyIn = group.members.some((m) => String(m.userId) === String(inviteeUserId));
    if (alreadyIn) {
      failed({ error: 'User is already in the group' });
      return;
    }

    if (group.members.length >= group.maxMembers) {
      failed({ error: 'Group is full' });
      return;
    }

    if (!allowInvite(String(userId))) {
      failed({ error: "You're inviting too fast. Wait a moment." });
      return;
    }

    // Names and pictures come from the accounts, not from whoever sent the invite.
    const account = (id: unknown) =>
      User.findByPk(Number(id), { attributes: ['userid', 'name', 'profilepic'] }).catch(() => null);
    const [invitee, sender] = await Promise.all([account(inviteeUserId), account(userId)]);
    if (!invitee) {
      failed({ error: 'User not found' });
      return;
    }
    // A block in chat covers rooms too: no invite either way. Whoever was blocked isn't told why.
    const block = await blockBetween(Number(userId), invitee.userid).catch(() => 'unknown');
    if (block) {
      failed({
        error:
          block === 'unknown'
            ? "Couldn't send the invite. Try again."
            : "You can't invite this person",
      });
      return;
    }

    if (
      batch &&
      (!socket.connected ||
        musicGroups.get(groupId) !== group ||
        !socket.rooms.has(roomOf(groupId)) ||
        !isHost(group, userId) ||
        findMember(group, inviteeUserId) ||
        group.members.length >= group.maxMembers ||
        group.removedIds.includes(String(inviteeUserId)))
    )
      return;

    // A host inviting someone they removed lets them back in; only the host, for a former co-host.
    if (group.removedIds.includes(String(inviteeUserId))) {
      const mayLetIn = formerOf(group, inviteeUserId)?.wasCoHost
        ? isHost(group, userId)
        : canManage(group, userId);
      if (!mayLetIn) {
        failed({ error: 'Only a host can invite them back' });
        return;
      }
      group.removedIds = group.removedIds.filter((id) => id !== String(inviteeUserId));
      settleRequest(group, inviteeUserId);
    }

    const inviter = findMember(group, userId);
    const inviterName = sender?.name ?? inviter?.userName;
    const inviterPic = sender?.profilepic ?? undefined;
    const invite = noteInvite(
      group,
      { userId: invitee.userid, userName: invitee.name, profilePic: invitee.profilepic },
      { userId: userId!, userName: inviter?.userName ?? inviterName }
    );
    metaChanged(io, group);
    setTimeout(() => {
      const live = musicGroups.get(groupId);
      // Only this invite: a newer one to the same person has its own timer.
      if (live?.invites[invite.userId]?.invitedAt !== invite.invitedAt) return;
      if (settleInvite(live, invite.userId)) metaChanged(io, live);
    }, INVITE_TTL_MS + 1000).unref();

    const invitePayload = {
      groupId,
      groupName: group.name,
      inviterName,
      inviterPic,
      inviterId: userId,
      timestamp: Date.now(),
    };

    console.log(`Sending real-time invite from ${userId} to ${inviteeUserId}`);
    io.to(String(inviteeUserId)).emit('group-invite-received', invitePayload);
    socket.emit('invite-sent', { inviteeUserId });
    recordRoomInvite(Number(userId), invitee.userid, { id: groupId, name: group.name }).catch(
      (err: unknown) => console.error('Leaving a room invite in chat failed:', err)
    );

    sendPushNotification(inviteeUserId, invitePayload, 'group-invite').catch((err) =>
      console.error('Failed to send invite push notification:', err)
    );

    GroupInvite.create({
      groupId,
      groupName: group.name,
      inviterId: Number(userId),
      inviterName: inviterName || 'User',
      inviterPic: inviterPic || null,
      inviteeId: Number(inviteeUserId),
      status: 'pending',
      expiresAt: new Date(invite.expiresAt),
    }).catch((err: Error) => console.error('Failed to persist invite:', err));
    return true;
  };
  socket.on('send-group-invite', (data: SendInviteSocketData) => invite(data));

  let hosting = false;
  socket.on('assistant:host', async (input: unknown, reply: unknown) => {
    if (typeof reply !== 'function' || userId == null) return;
    const request = hostRequest(input, Number(userId));
    if (!request || hosting || alreadyHosting())
      return reply({ error: 'Check the guest list and leave any current room first.' });
    hosting = true;
    try {
      const { name, deviceId, guestIds } = request;
      const result = await create(
        { name, deviceId, protocol: 2, createdBy: userId, userName: myProfile().userName },
        guestIds
      );
      if (!result?.groupId)
        return reply({ error: result?.error ?? 'Room creation failed. Check your rooms.' });
      const groupId = result.groupId;
      const outcomes = await Promise.all(
        guestIds.map((inviteeUserId) => invite({ groupId, inviteeUserId }, true).catch(() => false))
      );
      reply({ groupId, failed: guestIds.filter((_, i) => !outcomes[i]) });
    } catch {
      reply({ error: 'Couldn’t confirm the room. Check your rooms before retrying.' });
    } finally {
      hosting = false;
    }
  });

  socket.on('accept-group-invite', (data: AcceptInviteSocketData) => {
    if (!join(data)) return;
    const { groupId, userId: inviteeId, inviterId } = data;

    if (inviterId) {
      const { userName } = myProfile();
      io.to(String(inviterId)).emit('invite-accepted', { userId: inviteeId, userName });
    }

    GroupInvite.destroy({
      where: { groupId, inviteeId: Number(inviteeId), status: 'pending' },
    }).catch((err: Error) => console.error('Failed to delete invite record:', err));
  });

  socket.on('decline-group-invite', (data: { groupId: string; inviterId?: string | number }) => {
    const { groupId, inviterId } = data ?? {};
    if (typeof groupId !== 'string') return;
    endInvite(groupId, userId);

    if (inviterId) {
      io.to(String(inviterId)).emit('group-invite-declined', {
        userId,
        groupId,
      });
    }

    GroupInvite.destroy({
      where: { groupId, inviteeId: Number(userId), status: 'pending' },
    }).catch((err: Error) => console.error('Failed to delete invite record:', err));
  });

  const checkInvites = async () => {
    if (!userId) return;
    try {
      const invites = await GroupInvite.findAll({
        where: {
          inviteeId: Number(userId),
          status: 'pending',
          expiresAt: { [Op.gt]: new Date() },
        },
        order: [['createdAt', 'DESC']],
        limit: 1,
        raw: true,
      });

      if (invites.length > 0) {
        const invite = invites[0]!;
        const group = musicGroups.get(invite.groupId);
        if (group) {
          socket.emit('group-invite-received', {
            groupId: invite.groupId,
            groupName: invite.groupName,
            inviterName: invite.inviterName,
            inviterPic: invite.inviterPic,
            inviterId: invite.inviterId,
            timestamp: new Date(invite.createdAt).getTime(),
          });
        }
      }
    } catch (err) {
      console.error('Auto-fetch invites error:', err);
    }
  };

  socket.on('get-pending-invites', async () => {
    await checkInvites();
  });

  checkInvites().catch(console.error);
};
