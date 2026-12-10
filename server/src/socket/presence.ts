import type { Server, Socket } from 'socket.io';
import { Op } from 'sequelize';
import { emitToUsers, userRoom } from '@/features/chat/chat.realtime';
import { ChatBlock, ChatPresence, ConversationMember } from '@/models/index';
import { getIO } from '@/utils/socket-emitter';

/**
 * Who is online, from signed-in connections alone. Only the people someone has a conversation
 * with are told, never everyone.
 */

/**
 * A connection that drops on its own (network change, lift, tunnel) usually comes straight back,
 * so the user stays online that long. Closing the app or putting it away says so at once.
 */
const RECONNECT_GRACE_MS = 3000;
/** Disconnect reasons that mean the user left, rather than the network dropping. */
const DELIBERATE = new Set(['client namespace disconnect', 'server namespace disconnect']);

const online = new Set<number>();
const goingOffline = new Map<number, NodeJS.Timeout>();
// While a write is in flight, a conversation opened over HTTP can already show the transition.
const pendingLastSeen = new Map<number, Date>();
const pendingAnnouncement = new Map<number, Set<number>>();
const pendingPairRefresh = new Map<string, symbol>();
const pairKey = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;

export const isOnline = (userId: number): boolean => online.has(userId);

export const presenceOf = (userId: number, stored: Date | null) => {
  const online = isOnline(userId);
  return {
    online,
    lastSeenAt: online ? null : ((pendingLastSeen.get(userId) ?? stored)?.toISOString() ?? null),
  };
};

/** Whether any device of the user is connected. */
export const hasLiveConnection = (userId: number | string): boolean => {
  const rooms = getIO()?.sockets.adapter.rooms;
  return Boolean(rooms?.get(userRoom(userId))?.size || rooms?.get(String(userId))?.size);
};

/** Everyone `userId` has a conversation with: the people who may see whether they're online. */
const partnerIdsOf = async (userId: number): Promise<number[]> => {
  const mine = await ConversationMember.findAll({
    where: { userId },
    attributes: ['conversationId'],
  });
  if (mine.length === 0) return [];
  const partners = await ConversationMember.findAll({
    where: {
      conversationId: mine.map((membership) => membership.conversationId),
      userId: { [Op.ne]: userId },
    },
    attributes: ['userId'],
  });
  const ids = [...new Set(partners.map((partner) => partner.userId))];
  if (ids.length === 0) return ids;
  // Blocked either way, they don't see each other come and go.
  const blocks = await ChatBlock.findAll({
    where: {
      [Op.or]: [
        { blockerId: userId, blockedId: ids },
        { blockedId: userId, blockerId: ids },
      ],
    },
    attributes: ['blockerId', 'blockedId'],
  });
  const hidden = new Set(blocks.map((b) => (b.blockerId === userId ? b.blockedId : b.blockerId)));
  return ids.filter((id) => !hidden.has(id));
};

const announce = (userId: number, lastSeenAt: Date | null = null) => {
  const excluded = new Set<number>();
  pendingAnnouncement.set(userId, excluded);
  void partnerIdsOf(userId)
    .then((partners) => {
      if (pendingAnnouncement.get(userId) !== excluded) return;
      emitToUsers(
        partners.filter((id) => !excluded.has(id)),
        'presence:update',
        {
          userId,
          ...presenceOf(userId, lastSeenAt),
        }
      );
    })
    .catch((error) => console.error('Announcing presence failed:', error))
    .finally(() => {
      if (pendingAnnouncement.get(userId) === excluded) pendingAnnouncement.delete(userId);
    });
};

const saveLastSeen = async (userId: number, at: Date) => {
  const [, created] = await ChatPresence.findOrCreate({
    where: { userId },
    defaults: { userId, lastSeenAt: at },
  });
  if (!created) {
    await ChatPresence.update(
      { lastSeenAt: at },
      { where: { userId, lastSeenAt: { [Op.lt]: at } } }
    );
  }
};

export const hidePresenceBetween = (a: number, b: number): void => {
  // An in-flight partner query may have read the block list before this change.
  pendingAnnouncement.get(a)?.add(b);
  pendingAnnouncement.get(b)?.add(a);
  pendingPairRefresh.delete(pairKey(a, b));
  emitToUsers([a], 'presence:update', { userId: b, online: false, lastSeenAt: null });
  emitToUsers([b], 'presence:update', { userId: a, online: false, lastSeenAt: null });
};

export const refreshPresenceBetween = async (a: number, b: number): Promise<void> => {
  const key = pairKey(a, b);
  const refresh = Symbol();
  pendingPairRefresh.set(key, refresh);
  try {
    const rows = await ChatPresence.findAll({ where: { userId: [a, b] } });
    if (
      await ChatBlock.count({
        where: {
          [Op.or]: [
            { blockerId: a, blockedId: b },
            { blockerId: b, blockedId: a },
          ],
        },
      })
    )
      return;
    if (pendingPairRefresh.get(key) !== refresh) return;
    const lastSeen = new Map(rows.map((row) => [row.userId, row.lastSeenAt]));
    emitToUsers([a], 'presence:update', { userId: b, ...presenceOf(b, lastSeen.get(b) ?? null) });
    emitToUsers([b], 'presence:update', { userId: a, ...presenceOf(a, lastSeen.get(a) ?? null) });
  } finally {
    if (pendingPairRefresh.get(key) === refresh) pendingPairRefresh.delete(key);
  }
};

/**
 * Online means the app is open on some device: a socket counts unless its app said it went to
 * the background. Apps before 1.7.2 never say, so their sockets count while connected.
 */
const hasActiveSocket = (io: Server, userId: number, except?: Socket): boolean => {
  for (const id of io.sockets.adapter.rooms.get(userRoom(userId)) ?? []) {
    const socket = io.sockets.sockets.get(id);
    if (socket && socket !== except && socket.data.active !== false) return true;
  }
  return false;
};

const cancelGoingOffline = (userId: number) => {
  const timer = goingOffline.get(userId);
  if (timer) clearTimeout(timer);
  goingOffline.delete(userId);
};

const goOffline = (io: Server, userId: number, at: Date) => {
  cancelGoingOffline(userId);
  if (hasActiveSocket(io, userId) || !online.has(userId)) return;
  online.delete(userId);
  pendingLastSeen.set(userId, at);
  announce(userId, at);
  void saveLastSeen(userId, at)
    .catch((error) => console.error('Saving chat presence failed:', error))
    .finally(() => {
      if (pendingLastSeen.get(userId) === at) pendingLastSeen.delete(userId);
    });
};

export const presenceConnected = (userId: number): void => {
  cancelGoingOffline(userId);
  if (online.has(userId)) return;
  online.add(userId);
  announce(userId);
};

/** The app on this socket came to the front or went to the background. */
export const presenceActive = (io: Server, socket: Socket, userId: number, active: boolean) => {
  if (socket.data.active === active) return;
  socket.data.active = active;
  if (active) presenceConnected(userId);
  else goOffline(io, userId, new Date());
};

export const presenceDisconnected = (
  io: Server,
  socket: Socket,
  userId: number,
  reason: string
): void => {
  if (socket.data.active === false || hasActiveSocket(io, userId, socket)) return;
  const at = new Date();
  if (DELIBERATE.has(reason)) {
    goOffline(io, userId, at);
    return;
  }
  if (goingOffline.has(userId)) return;
  goingOffline.set(
    userId,
    setTimeout(() => goOffline(io, userId, at), RECONNECT_GRACE_MS)
  );
};
