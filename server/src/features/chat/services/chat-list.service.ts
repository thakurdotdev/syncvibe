import { Op, type Transaction } from 'sequelize';
import { ChatStar, ConversationMember, Message } from '@/models/index';
import { clearMessageNotification } from '@/socket/notification';
import { ChatError, invalid } from '../chat.errors';
import { emitToUsers } from '../chat.realtime';
import { parseId } from '../chat.validation';
import { requireMembers } from './conversation.service';
import { pinsFor } from './pin.service';

/**
 * How each person keeps their own list: pinned chats on top, archived ones out of the way, and
 * chats marked unread to come back to. Only the person's own devices hear about a change
 * (chat:settings), and the other person never knows.
 */

export const MAX_PINNED = 3;

const parseFlag = (value: unknown, name: string): boolean => {
  if (typeof value !== 'boolean') throw invalid(`${name} must be true or false`);
  return value;
};

/** What a device needs to show the conversation's place in the list. */
export interface ListSettings {
  conversationId: number;
  pinnedAt: string | null;
  archived: boolean;
  markedUnread: boolean;
}

const settingsOf = (member: ConversationMember): ListSettings => ({
  conversationId: member.conversationId,
  pinnedAt: member.pinnedAt?.toISOString() ?? null,
  archived: member.archived,
  markedUnread: member.markedUnread,
});

const change = async (
  userId: number,
  conversationId: number,
  values: Partial<Pick<ConversationMember, 'pinnedAt' | 'archived' | 'markedUnread'>>
): Promise<ListSettings> => {
  const [, rows] = await ConversationMember.update(values, {
    where: { conversationId, userId },
    returning: true,
  });
  const settings = settingsOf(rows[0]!);
  emitToUsers([userId], 'chat:settings', settings);
  return settings;
};

/**
 * Pins a conversation to the top of your list, or unpins it. Up to three; an archived chat comes
 * out of Archived when pinned.
 */
export const setPinned = async (
  userId: number,
  conversationIdInput: unknown,
  pinnedInput: unknown
): Promise<ListSettings> => {
  const conversationId = parseId(conversationIdInput, 'conversationId');
  const pinned = parseFlag(pinnedInput, 'pinned');
  await requireMembers(conversationId, userId);

  if (!pinned) return change(userId, conversationId, { pinnedAt: null });

  const member = await ConversationMember.findOne({ where: { conversationId, userId } });
  if (member?.pinnedAt) return settingsOf(member);
  const others = await ConversationMember.count({
    where: { userId, pinnedAt: { [Op.ne]: null }, conversationId: { [Op.ne]: conversationId } },
  });
  if (others >= MAX_PINNED) {
    throw new ChatError('FORBIDDEN', `You can pin up to ${MAX_PINNED} chats`);
  }
  return change(userId, conversationId, { pinnedAt: new Date(), archived: false });
};

/** Archives a conversation (it leaves your list, and unpins) or brings it back. */
export const setArchived = async (
  userId: number,
  conversationIdInput: unknown,
  archivedInput: unknown
): Promise<ListSettings> => {
  const conversationId = parseId(conversationIdInput, 'conversationId');
  const archived = parseFlag(archivedInput, 'archived');
  await requireMembers(conversationId, userId);
  return change(userId, conversationId, archived ? { archived, pinnedAt: null } : { archived });
};

/** Marks a conversation unread to come back to it, or clears that. Reading it also clears it. */
export const setMarkedUnread = async (
  userId: number,
  conversationIdInput: unknown,
  unreadInput: unknown
): Promise<ListSettings> => {
  const conversationId = parseId(conversationIdInput, 'conversationId');
  const markedUnread = parseFlag(unreadInput, 'unread');
  await requireMembers(conversationId, userId);
  return change(userId, conversationId, { markedUnread });
};

/**
 * A new message brings an archived conversation back for the people it was sent to, unless they
 * muted it: then it stays archived, quietly. Devices apply the same rule to the message they get,
 * so no event is sent for it.
 */
export const unarchiveFor = async (
  conversationId: number,
  senderId: number,
  transaction: Transaction
): Promise<void> => {
  await ConversationMember.update(
    { archived: false },
    {
      where: { conversationId, userId: { [Op.ne]: senderId }, archived: true, muted: false },
      transaction,
    }
  );
};

/**
 * Deletes the chat for you alone: everything in it so far leaves your devices and your list, and
 * your stars on it go. The other person keeps their copy and isn't told; your read position
 * doesn't move, so they don't see their messages as read. The next message brings it back.
 */
export const clearConversation = async (
  userId: number,
  conversationIdInput: unknown
): Promise<ListSettings & { clearedMessageId: number }> => {
  const conversationId = parseId(conversationIdInput, 'conversationId');
  await requireMembers(conversationId, userId);
  const lastId = Number(await Message.max('id', { where: { conversationId } })) || 0;

  const [, rows] = await ConversationMember.update(
    { clearedMessageId: lastId, pinnedAt: null, archived: false, markedUnread: false },
    {
      where: { conversationId, userId, clearedMessageId: { [Op.lt]: lastId } },
      returning: true,
    }
  );
  const member =
    rows[0] ?? (await ConversationMember.findOne({ where: { conversationId, userId } }));
  const stars = await ChatStar.findAll({ where: { userId }, attributes: ['messageId'] });
  if (stars.length) {
    const gone = await Message.findAll({
      where: {
        conversationId,
        id: { [Op.in]: stars.map((star) => star.messageId), [Op.lte]: lastId },
      },
      attributes: ['id'],
    });
    if (gone.length) {
      await ChatStar.destroy({ where: { userId, messageId: gone.map((m) => m.id) } });
    }
  }
  clearMessageNotification(userId, conversationId).catch(() => {});

  const settings = { ...settingsOf(member!), clearedMessageId: member!.clearedMessageId };
  emitToUsers([userId], 'chat:settings', settings);
  // What was pinned in what you deleted is no longer yours to see.
  emitToUsers([userId], 'chat:pins', await pinsFor(conversationId, userId));
  return settings;
};

/** Reading a conversation clears "marked unread" on it, on all your devices. */
export const clearMarkedUnread = async (conversationId: number, userId: number): Promise<void> => {
  const [cleared] = await ConversationMember.update(
    { markedUnread: false },
    { where: { conversationId, userId, markedUnread: true } }
  );
  if (cleared) emitToUsers([userId], 'chat:settings', { conversationId, markedUnread: false });
};
