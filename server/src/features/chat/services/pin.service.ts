import { Op } from 'sequelize';
import sequelize from '@/utils/sequelize';
import { Message } from '@/models/index';
import { createRateLimiter } from '@/utils/rate-limiter';
import { ChatError, invalid, notFound } from '../chat.errors';
import { emitToUsers } from '../chat.realtime';
import type { MessageDto } from '../chat.types';
import { parseId } from '../chat.validation';
import { requireNotBlocked } from './block.service';
import { clearedUpTo, requireMembers } from './conversation.service';
import { presentMessages } from './message.presenter';

/**
 * Pinned messages: up to three per conversation, at the top of the chat for both people. Either
 * of them can pin or unpin; pinning a fourth lets go of the one pinned longest ago. A message
 * deleted for everyone stops being pinned. Each person is sent the list as they see it, without
 * what they deleted for themselves (chat:pins).
 */

export const MAX_PINNED_MESSAGES = 3;

const allowPin = createRateLimiter({ limit: 20, windowMs: 10_000 });

export interface PinsDto {
  conversationId: number;
  /** The latest pinned first. */
  messages: (MessageDto & { pinnedAt: string; pinnedBy: number | null })[];
}

/** The conversation's pinned messages as `userId` sees them. */
export const pinsFor = async (conversationId: number, userId: number): Promise<PinsDto> => {
  const cleared = await clearedUpTo(conversationId, userId);
  const rows = await Message.findAll({
    where: {
      conversationId,
      deletedAt: null,
      pinnedAt: { [Op.ne]: null },
      id: { [Op.gt]: cleared },
    },
    order: [['pinnedAt', 'DESC']],
    limit: MAX_PINNED_MESSAGES,
  });
  const presented = await presentMessages(rows);
  return {
    conversationId,
    messages: presented.map((message, index) => ({
      ...message,
      pinnedAt: rows[index]!.pinnedAt!.toISOString(),
      pinnedBy: rows[index]!.pinnedBy,
    })),
  };
};

export const listPins = async (userId: number, conversationIdInput: unknown): Promise<PinsDto> => {
  const conversationId = parseId(conversationIdInput, 'conversationId');
  await requireMembers(conversationId, userId);
  return pinsFor(conversationId, userId);
};

/** Tells everyone in the conversation what is pinned now, each as they see it. */
export const announcePins = async (conversationId: number, members: number[]): Promise<void> => {
  await Promise.all(
    members.map(async (memberId) =>
      emitToUsers([memberId], 'chat:pins', await pinsFor(conversationId, memberId))
    )
  );
};

/** Pins or unpins a message: `{ messageId, pinned }`. Answers with the pins as the asker sees them. */
export const setMessagePinned = async (
  userId: number,
  input: Record<string, unknown>
): Promise<PinsDto> => {
  const messageId = parseId(input.messageId, 'messageId');
  if (typeof input.pinned !== 'boolean') throw invalid('pinned must be true or false');
  const pinned = input.pinned;
  if (!allowPin(userId)) {
    throw new ChatError('RATE_LIMITED', "You're doing that too fast. Wait a moment.");
  }

  const message = await Message.findOne({ where: { id: messageId, deletedAt: null } });
  if (!message) throw notFound('Message');
  let members: number[];
  try {
    members = await requireMembers(message.conversationId, userId);
  } catch {
    throw notFound('Message');
  }
  if (message.type === 'call') throw new ChatError('FORBIDDEN', "Calls can't be pinned");
  if (message.id <= (await clearedUpTo(message.conversationId, userId))) throw notFound('Message');
  for (const other of members.filter((id) => id !== userId)) {
    await requireNotBlocked(userId, other);
  }
  const { conversationId } = message;

  if (pinned === Boolean(message.pinnedAt)) return pinsFor(conversationId, userId);

  if (pinned) {
    await sequelize.transaction(async (transaction) => {
      const current = await Message.findAll({
        where: { conversationId, pinnedAt: { [Op.ne]: null }, deletedAt: null },
        order: [['pinnedAt', 'DESC']],
        attributes: ['id'],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      const overflow = current.slice(MAX_PINNED_MESSAGES - 1).map((row) => row.id);
      if (overflow.length) {
        await Message.update(
          { pinnedAt: null, pinnedBy: null },
          { where: { id: overflow }, transaction }
        );
      }
      await message.update({ pinnedAt: new Date(), pinnedBy: userId }, { transaction });
    });
  } else {
    await message.update({ pinnedAt: null, pinnedBy: null });
  }

  await announcePins(conversationId, members);
  return pinsFor(conversationId, userId);
};
