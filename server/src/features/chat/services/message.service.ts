import type { ActivityPlatform } from '@/features/auth/device';
import { randomUUID } from 'node:crypto';
import { v2 as Cloudinary } from 'cloudinary';
import { Op, QueryTypes, type Transaction } from 'sequelize';
import sequelize from '@/utils/sequelize';
import {
  ChatStar,
  Conversation,
  ConversationMember,
  Message,
  MessageReaction,
  User,
} from '@/models/index';
import { createRateLimiter } from '@/utils/rate-limiter';
import { clearMessageNotification, sendPushNotification } from '@/socket/notification';
import { ChatError, invalid, notFound } from '../chat.errors';
import { emitToUsers, emitWithConfirmation } from '../chat.realtime';
import type { CallDto, MessageDto, ReceiptDto } from '../chat.types';
import { likeContains } from '@/utils/helpers';
import {
  parseAttachment,
  parseBody,
  parseClientId,
  parseEmoji,
  parseGif,
  parseSound,
  parseId,
  parseOptionalId,
  parsePageSize,
  parseSearch,
  parseSharedKind,
  type SharedKind,
} from '../chat.validation';
import {
  isStoredFile,
  type ContentMeta,
  type MessageAttachment,
  type MessageMeta,
  type RoomMeta,
} from '@/models/chat/message.model';
import { catalogSong, UnknownSongError } from '@/features/music/services/catalog.service';
import { Song } from '@/models/index';
import {
  claimAttachment,
  copyAttachment,
  prepareAttachment,
  removeAttachmentOf,
} from './attachment.service';
import { blockBetween, isMuted, requireNotBlocked } from './block.service';
import { clearMarkedUnread, unarchiveFor } from './chat-list.service';
import { queueLinkPreview } from './link-preview.service';
import { announcePins } from './pin.service';
import {
  clearedUpTo,
  ensureDirectConversation,
  findDirectConversationId,
  requireMembers,
} from './conversation.service';
import { attachmentLabel, presentMessages } from './message.presenter';
import { songCover, songText } from '../chat.songs';

// Per person, across all their devices. Far above what typing by hand reaches.
const allowSend = createRateLimiter({ limit: 30, windowMs: 10_000 });
const allowChange = createRateLimiter({ limit: 60, windowMs: 10_000 });

const limit = (allowed: boolean) => {
  if (!allowed) throw new ChatError('RATE_LIMITED', "You're doing that too fast. Wait a moment.");
};

const others = (members: number[], userId: number) => members.filter((id) => id !== userId);

// ── Sending ─────────────────────────────────────────────────────────────────

const pushPreview = (message: MessageDto) =>
  message.body ||
  (message.type === 'gif' ? 'GIF' : attachmentLabel(message.attachment)) ||
  'New message';

/** A photo shows in the notification itself; the link lasts long enough for that. */
const pushImage = (message: MessageDto) =>
  message.attachment?.kind === 'image'
    ? message.attachment.url
    : message.song
      ? songCover(message.song)
      : null;

/**
 * Sends a new message to everyone's devices. If none of the recipient's devices confirms it, they
 * get a push notification; if one does, the message counts as delivered.
 */
const announceMessage = (message: MessageDto, members: number[]): void => {
  emitToUsers([message.senderId], 'chat:message', { message });

  for (const recipientId of others(members, message.senderId)) {
    void (async () => {
      const confirmed = await emitWithConfirmation(recipientId, 'chat:message', { message });
      if (confirmed) {
        await markDelivered(recipientId, message.conversationId, message.id);
        return;
      }
      // A call rings, and a room invite sends its own notification: no second one here.
      if (message.type === 'call' || message.type === 'room') return;
      if (await isMuted(message.conversationId, recipientId)) return;
      const sender = await User.findByPk(message.senderId, { attributes: ['name'] });
      await sendPushNotification(recipientId, {
        senderName: sender?.name,
        content: pushPreview(message),
        conversationId: message.conversationId,
        messageId: message.id,
        sentAt: message.createdAt,
        senderid: message.senderId,
        imageUrl: pushImage(message),
      });
    })().catch((error) => console.error('Announcing a chat message failed:', error));
  }
};

interface NewMessage {
  platform?: ActivityPlatform | null;
  conversationId: number;
  senderId: number;
  clientId: string;
  type: MessageDto['type'];
  body: string | null;
  attachment: MessageAttachment | null;
  meta: MessageMeta | null;
  replyToId: number | null;
}

/**
 * Stores a message once. A device that didn't hear back sends the same clientId again and gets
 * the message it already stored, instead of a second copy: (sender, clientId) is unique.
 */
const storeMessage = async (
  input: NewMessage,
  transaction: Transaction,
  read: boolean
): Promise<{ message: Message; created: boolean; receipt: ReceiptDto | null }> => {
  const [message, created] = await Message.findOrCreate({
    where: { senderId: input.senderId, clientId: input.clientId },
    defaults: input,
    transaction,
  });

  if (!created) {
    if (message.conversationId !== input.conversationId || message.deletedAt) {
      throw invalid('This message was already sent');
    }
    return { message, created, receipt: null };
  }

  if (isStoredFile(input.attachment)) {
    await claimAttachment(input.attachment.id, message.id, transaction);
  }
  await unarchiveFor(input.conversationId, input.senderId, transaction);

  await Conversation.update(
    { lastMessageAt: message.createdAt },
    {
      where: {
        id: input.conversationId,
        [Op.or]: [{ lastMessageAt: null }, { lastMessageAt: { [Op.lt]: message.createdAt } }],
      },
      transaction,
    }
  );
  // Sending from the conversation means you have seen everything above it. A reply from a
  // notification only shows those messages reached you: they stay unread until marked read.
  const now = new Date();
  const [, moved] = await ConversationMember.update(
    read
      ? {
          lastReadMessageId: message.id,
          lastReadAt: now,
          lastDeliveredMessageId: message.id,
          lastDeliveredAt: now,
        }
      : { lastDeliveredMessageId: message.id, lastDeliveredAt: now },
    {
      where: {
        conversationId: input.conversationId,
        userId: input.senderId,
        [read ? 'lastReadMessageId' : 'lastDeliveredMessageId']: { [Op.lt]: message.id },
      },
      transaction,
      returning: true,
    }
  );
  return { message, created, receipt: moved[0] ? toReceipt(moved[0]) : null };
};

/** The catalog's copy of a song a device shared; refused if the song API doesn't know it. */
const sharedSong = async (named: unknown): Promise<Song> => {
  try {
    return await catalogSong(named);
  } catch (error) {
    if (error instanceof UnknownSongError) throw invalid("That song isn't available");
    throw error;
  }
};

export interface SendOptions {
  /** False for a reply from a notification, which doesn't mean the conversation was read. */
  read?: boolean;
  platform?: ActivityPlatform | null;
}

export const sendMessage = async (
  senderId: number,
  input: Record<string, unknown>,
  { read = true, platform }: SendOptions = {}
): Promise<MessageDto> => {
  const conversationId = parseId(input.conversationId, 'conversationId');
  const clientId = parseClientId(input.clientId);
  const replyToId = parseOptionalId(input.replyToId, 'replyToId');
  // A GIF or a song is a message of its own: no text and no file with it.
  const sharing = input.song != null;
  const gif = sharing || input.gif == null ? null : parseGif(input.gif);
  const sound = !sharing && !gif && input.sound != null ? parseSound(input.sound) : undefined;
  const alone = sharing || Boolean(gif || sound);
  const typed = alone ? null : parseBody(input.body);
  // A file uploaded to the chat bucket; or, from app versions before that, a Cloudinary photo.
  const hasFile = !alone && input.attachmentId != null;
  const legacyPhoto = alone || hasFile ? null : parseAttachment(input.attachment);
  if (!typed && !hasFile && !legacyPhoto && !alone) {
    throw invalid('A message needs text or a file');
  }

  const members = await requireMembers(conversationId, senderId);
  limit(allowSend(senderId));
  for (const recipientId of others(members, senderId)) {
    await requireNotBlocked(senderId, recipientId);
  }
  const song = sharing ? await sharedSong(input.song) : null;
  const body = song ? songText(song) : sound ? '🔊 ' + sound.name : typed;
  const attachment: MessageAttachment | null = gif
    ? gif
    : hasFile
      ? await prepareAttachment(senderId, conversationId, input.attachmentId)
      : legacyPhoto;
  const type = song
    ? 'song'
    : gif
      ? 'gif'
      : !attachment
        ? 'text'
        : isStoredFile(attachment) && attachment.kind !== 'image'
          ? 'file'
          : 'image';

  const message = await storeAndAnnounce(
    {
      conversationId,
      senderId,
      platform,
      clientId,
      type,
      body,
      attachment,
      meta: song ? { songId: song.songId } : sound ? { sound } : null,
      replyToId,
    },
    members,
    read
  );
  if (message.type === 'text' && !sound) queueLinkPreview(message.id, senderId);
  return message;
};

/** Stores a new message once and tells everyone in the conversation, the sender's devices too. */
const storeAndAnnounce = async (
  input: NewMessage,
  members: number[],
  read: boolean
): Promise<MessageDto> => {
  const { message, created, receipt } = await sequelize.transaction(async (transaction) => {
    if (input.replyToId) {
      const target = await Message.findOne({
        where: { id: input.replyToId, conversationId: input.conversationId, deletedAt: null },
        attributes: ['id'],
        transaction,
      });
      if (!target) throw invalid('The message you replied to is no longer there');
    }

    const stored = await storeMessage(input, transaction, read);
    const [presented] = await presentMessages([stored.message], transaction);
    return { message: presented!, created: stored.created, receipt: stored.receipt };
  });

  if (created) {
    announceMessage(message, members);
    // After the message, so devices already have it when its sender's position moves.
    if (receipt) emitToUsers(members, 'chat:receipt', receipt);
  }
  return message;
};

/**
 * Sends a copy of a message you can see to another of your conversations, marked forwarded. A
 * file is copied too: each file belongs to one message, and goes when that message is deleted.
 * Like sending, the device's clientId makes a second try return the copy already made.
 */
export const forwardMessage = async (
  userId: number,
  input: Record<string, unknown>,
  platform?: ActivityPlatform | null
): Promise<MessageDto> => {
  const messageId = parseId(input.messageId, 'messageId');
  const conversationId = parseId(input.conversationId, 'conversationId');
  const clientId = parseClientId(input.clientId);

  const { message: source } = await loadForMember(messageId, userId);
  if (source.type === 'call' || source.type === 'room') {
    throw new ChatError('FORBIDDEN', "This can't be forwarded");
  }
  const members = await requireMembers(conversationId, userId);
  limit(allowSend(userId));
  for (const recipientId of others(members, userId)) {
    await requireNotBlocked(userId, recipientId);
  }

  // Sent again after a lost reply: the copy is already there, so no second file is made.
  const existing = await Message.findOne({
    where: { senderId: userId, clientId },
    attributes: ['id'],
  });
  const attachment =
    !existing && isStoredFile(source.attachment)
      ? await copyAttachment(userId, source.attachment, conversationId)
      : source.attachment;
  // Not a call, which was refused above: its meta is about the content.
  const sourceMeta = source.meta as ContentMeta | null;
  const songId = source.type === 'song' ? sourceMeta?.songId : undefined;
  const link = source.type === 'text' ? sourceMeta?.link : undefined;

  return storeAndAnnounce(
    {
      conversationId,
      senderId: userId,
      platform,
      clientId,
      type: source.type,
      body: source.body,
      attachment,
      meta: {
        forwarded: true,
        ...(sourceMeta?.sound ? { sound: sourceMeta.sound } : {}),
        ...(songId ? { songId } : {}),
        ...(link ? { link } : {}),
      },
      replyToId: null,
    },
    members,
    true
  );
};

/**
 * Adds a call to the conversation two people already have, as a message both of them see. Calls
 * start from a conversation, so there is one; a call can't create it.
 */
export const recordCall = async (
  callerId: number,
  receiverId: number,
  call: CallDto
): Promise<void> => {
  if (!Number.isSafeInteger(callerId) || !Number.isSafeInteger(receiverId)) return;
  const conversationId = await findDirectConversationId(callerId, receiverId);
  if (!conversationId) return;

  const { message, receipt } = await sequelize.transaction(async (transaction) => {
    const stored = await storeMessage(
      {
        conversationId,
        senderId: callerId,
        clientId: `call-${randomUUID()}`,
        type: 'call',
        body: null,
        attachment: null,
        meta: call,
        replyToId: null,
      },
      transaction,
      true
    );
    return {
      message: (await presentMessages([stored.message], transaction))[0]!,
      receipt: stored.receipt,
    };
  });

  const members = await requireMembers(conversationId, callerId);
  announceMessage(message, members);
  if (receipt) emitToUsers(members, 'chat:receipt', receipt);
};

/**
 * Leaves an invite to listen together in the inviter's chat with the person invited, as a card
 * both of them see (made if they have no chat yet). Called once the room has sent the invite;
 * inviting again to the same room right after adds no second card.
 */
export const recordRoomInvite = async (
  inviterId: number,
  inviteeId: number,
  room: { id: string; name: string }
): Promise<void> => {
  if (!Number.isSafeInteger(inviterId) || !Number.isSafeInteger(inviteeId)) return;
  const conversationId = await ensureDirectConversation(inviterId, inviteeId);
  const last = await Message.findOne({
    where: { conversationId, deletedAt: null },
    order: [['id', 'DESC']],
    attributes: ['type', 'senderId', 'meta'],
  });
  if (
    last?.type === 'room' &&
    last.senderId === inviterId &&
    (last.meta as RoomMeta | null)?.roomId === room.id
  ) {
    return;
  }
  const members = await requireMembers(conversationId, inviterId);
  await storeAndAnnounce(
    {
      conversationId,
      senderId: inviterId,
      clientId: `room-${randomUUID()}`,
      type: 'room',
      body: `🎧 Join me in ${room.name}`,
      attachment: null,
      meta: { roomId: room.id, roomName: room.name },
      replyToId: null,
    },
    members,
    true
  );
};

// ── Reading history ─────────────────────────────────────────────────────────

/** A page of messages, oldest first. Without `before` it is the latest page. */
export const listMessages = async (
  userId: number,
  conversationIdInput: unknown,
  query: { before?: unknown; limit?: unknown }
): Promise<{ messages: MessageDto[]; hasMore: boolean }> => {
  const conversationId = parseId(conversationIdInput, 'conversationId');
  const before = parseOptionalId(query.before, 'before');
  const pageSize = parsePageSize(query.limit);
  await requireMembers(conversationId, userId);
  const cleared = await clearedUpTo(conversationId, userId);

  const found = await Message.findAll({
    where: {
      conversationId,
      deletedAt: null,
      id: { [Op.gt]: cleared, ...(before ? { [Op.lt]: before } : {}) },
    },
    order: [['id', 'DESC']],
    // One extra tells whether there is anything older.
    limit: pageSize + 1,
  });

  const hasMore = found.length > pageSize;
  const messages = await presentMessages(found.slice(0, pageSize).reverse());
  return { messages, hasMore };
};

const SEARCH_LIMIT = 50;

/**
 * Messages in a conversation whose text, or file name, has the words in it: the latest 50,
 * newest first. A plain substring match, so it finds parts of words and any script.
 */
export const searchMessages = async (
  userId: number,
  conversationIdInput: unknown,
  queryInput: unknown
): Promise<{ messages: MessageDto[] }> => {
  const conversationId = parseId(conversationIdInput, 'conversationId');
  const query = parseSearch(queryInput);
  await requireMembers(conversationId, userId);
  const pattern = likeContains(query);
  const cleared = await clearedUpTo(conversationId, userId);

  const found = await Message.findAll({
    where: {
      conversationId,
      deletedAt: null,
      id: { [Op.gt]: cleared },
      type: ['text', 'image', 'file', 'song'],
      [Op.or]: [
        { body: { [Op.iLike]: pattern } },
        sequelize.where(sequelize.literal("attachment->>'name'"), { [Op.iLike]: pattern }),
      ],
    },
    order: [['id', 'DESC']],
    limit: SEARCH_LIMIT,
  });
  return { messages: await presentMessages(found) };
};

const SHARED_PAGE_SIZE = 60;

/** Which messages each of a chat's info tabs lists. GIFs aren't media here; they're replies. */
const sharedWhere = (kind: SharedKind) => {
  const fileKind = sequelize.literal("attachment->>'kind'");
  switch (kind) {
    case 'media':
      return {
        [Op.or]: [
          { type: 'image' },
          { type: 'file', [Op.and]: [sequelize.where(fileKind, 'video')] },
        ],
      };
    case 'songs':
      return { type: 'song' };
    case 'links':
      return {
        type: 'text',
        [Op.or]: [
          sequelize.where(sequelize.literal("meta->'link'"), Op.ne, null),
          { body: { [Op.iRegexp]: 'https?://' } },
        ],
      };
    case 'files':
      return {
        type: 'file',
        [Op.and]: [sequelize.where(fileKind, { [Op.in]: ['audio', 'file'] })],
      };
  }
};

/**
 * What has been shared in a conversation, for its info page: photos and videos, songs, links or
 * files (voice messages among them). Newest first, a page at a time, without what you deleted.
 */
export const listShared = async (
  userId: number,
  conversationIdInput: unknown,
  query: { kind?: unknown; before?: unknown }
): Promise<{ messages: MessageDto[]; hasMore: boolean }> => {
  const conversationId = parseId(conversationIdInput, 'conversationId');
  const kind = parseSharedKind(query.kind);
  const before = parseOptionalId(query.before, 'before');
  await requireMembers(conversationId, userId);
  const cleared = await clearedUpTo(conversationId, userId);

  const found = await Message.findAll({
    where: {
      conversationId,
      deletedAt: null,
      id: { [Op.gt]: cleared, ...(before ? { [Op.lt]: before } : {}) },
      ...sharedWhere(kind),
    },
    order: [['id', 'DESC']],
    limit: SHARED_PAGE_SIZE + 1,
  });
  return {
    messages: await presentMessages(found.slice(0, SHARED_PAGE_SIZE)),
    hasMore: found.length > SHARED_PAGE_SIZE,
  };
};

const MAX_SHARED_SONGS = 200;

/**
 * "Our songs": every song the two of you shared in the conversation, each once, the latest shared
 * first, as the catalog has them, ready to play as a queue. Who shared it comes with each.
 */
export const listSharedSongs = async (
  userId: number,
  conversationIdInput: unknown
): Promise<{
  songs: { song: Record<string, unknown>; messageId: number; sharedBy: number; sharedAt: string }[];
}> => {
  const conversationId = parseId(conversationIdInput, 'conversationId');
  await requireMembers(conversationId, userId);
  const cleared = await clearedUpTo(conversationId, userId);

  const rows = await Message.findAll({
    where: { conversationId, deletedAt: null, type: 'song', id: { [Op.gt]: cleared } },
    attributes: ['id', 'senderId', 'meta', 'createdAt'],
    order: [['id', 'DESC']],
    limit: MAX_SHARED_SONGS * 2,
  });
  const latest = new Map<string, Message>();
  for (const row of rows) {
    const songId = (row.meta as ContentMeta | null)?.songId;
    if (songId && !latest.has(songId)) latest.set(songId, row);
  }
  const ids = [...latest.keys()].slice(0, MAX_SHARED_SONGS);
  if (ids.length === 0) return { songs: [] };

  const catalog = await Song.findAll({
    where: { songId: ids },
    attributes: ['songId', 'songData'],
  });
  const byId = new Map(catalog.map((row) => [row.songId, row.songData]));
  return {
    songs: ids.flatMap((songId) => {
      const song = byId.get(songId);
      const shared = latest.get(songId)!;
      return song
        ? [
            {
              song,
              messageId: shared.id,
              sharedBy: shared.senderId,
              sharedAt: shared.createdAt.toISOString(),
            },
          ]
        : [];
    }),
  };
};

// ── Changing a message ──────────────────────────────────────────────────────

/** The message with its conversation's members, as long as `userId` is one of them. */
const loadForMember = async (messageId: number, userId: number) => {
  const message = await Message.findOne({ where: { id: messageId, deletedAt: null } });
  if (!message) throw notFound('Message');
  try {
    return { message, members: await requireMembers(message.conversationId, userId) };
  } catch {
    throw notFound('Message');
  }
};

const present = async (message: Message): Promise<MessageDto> =>
  (await presentMessages([message]))[0]!;

export const editMessage = async (
  userId: number,
  input: Record<string, unknown>
): Promise<MessageDto> => {
  const messageId = parseId(input.messageId, 'messageId');
  const body = parseBody(input.body);
  limit(allowChange(userId));

  const { message, members } = await loadForMember(messageId, userId);
  const forwarded = message.type !== 'call' && (message.meta as ContentMeta | null)?.forwarded;
  if (
    message.senderId !== userId ||
    forwarded ||
    (message.meta as ContentMeta | null)?.sound ||
    !['text', 'image', 'file'].includes(message.type)
  ) {
    throw new ChatError('FORBIDDEN', "You can't edit this message");
  }
  // A file can lose its caption; a text message can't become empty.
  if (!body && !message.attachment) throw invalid("A message can't be empty");
  if (body === message.body) return present(message);

  await message.update({ body, editedAt: new Date() });
  // The link may have changed: the preview follows the new text a moment later.
  if (message.type === 'text') queueLinkPreview(message.id, userId);

  const updated = await present(message);
  emitToUsers(members, 'chat:message:updated', { message: updated });
  return updated;
};

/** `chat/chat_6_1793889690_ab12` from the address Cloudinary gave the upload. */
const cloudinaryPublicId = (url: string): string | null =>
  /\/(chat\/chat_[A-Za-z0-9_]+)\.[a-z0-9]+$/i.exec(url)?.[1] ?? null;

/**
 * Deletes for everyone. The row stays so replies to it can say it's gone, but the text and the
 * photo don't: the content is removed here and the file from storage.
 */
export const deleteMessage = async (
  userId: number,
  input: Record<string, unknown>
): Promise<{ conversationId: number; messageId: number }> => {
  const messageId = parseId(input.messageId, 'messageId');
  limit(allowChange(userId));

  const { message, members } = await loadForMember(messageId, userId);
  if (message.senderId !== userId || message.type === 'call') {
    throw new ChatError('FORBIDDEN', "You can't delete this message");
  }
  const { conversationId, attachment } = message;
  const wasPinned = Boolean(message.pinnedAt);

  const lastMessage = await sequelize.transaction(async (transaction) => {
    await message.update(
      { deletedAt: new Date(), body: null, attachment: null, meta: null, pinnedAt: null },
      { transaction }
    );
    await MessageReaction.destroy({ where: { messageId }, transaction });
    await ChatStar.destroy({ where: { messageId }, transaction });
    const latest = await Message.findOne({
      where: { conversationId, deletedAt: null },
      order: [['id', 'DESC']],
      transaction,
    });
    return latest ? (await presentMessages([latest], transaction))[0]! : null;
  });

  if (isStoredFile(attachment)) {
    removeAttachmentOf(messageId).catch((error: unknown) =>
      console.error('Removing a deleted chat file failed:', error)
    );
  }
  const publicId =
    attachment && !isStoredFile(attachment) ? cloudinaryPublicId(attachment.url) : null;
  // A forwarded copy shares the photo: it goes only once no message shows it any more.
  const stillShown =
    publicId &&
    attachment &&
    !isStoredFile(attachment) &&
    (await Message.count({
      where: {
        deletedAt: null,
        [Op.and]: [sequelize.where(sequelize.literal("attachment->>'url'"), attachment.url)],
      },
    })) > 0;
  if (publicId && !stillShown) {
    Cloudinary.uploader
      .destroy(publicId, { invalidate: true })
      .catch((error: unknown) => console.error('Removing a deleted chat photo failed:', error));
  }

  // The new last message lets conversation lists fix their preview without asking again.
  emitToUsers(members, 'chat:message:deleted', { conversationId, messageId, lastMessage });
  if (wasPinned) {
    announcePins(conversationId, members).catch((error: unknown) =>
      console.error('Announcing pins after a delete failed:', error)
    );
  }
  return { conversationId, messageId };
};

/** Sets, replaces or (with no emoji) removes the user's reaction to a message. */
export const setReaction = async (
  userId: number,
  input: Record<string, unknown>
): Promise<MessageDto> => {
  const messageId = parseId(input.messageId, 'messageId');
  const emoji = parseEmoji(input.emoji);
  limit(allowChange(userId));

  const { message, members } = await loadForMember(messageId, userId);
  if (message.type === 'call') throw new ChatError('FORBIDDEN', "You can't react to a call");

  if (emoji) {
    await MessageReaction.upsert({ messageId, userId, emoji, createdAt: new Date() });
  } else {
    await MessageReaction.destroy({ where: { messageId, userId } });
  }

  const updated = await present(message);
  emitToUsers(members, 'chat:message:updated', { message: updated });
  return updated;
};

// ── Read and delivered positions ────────────────────────────────────────────

const toReceipt = (member: ConversationMember): ReceiptDto => ({
  conversationId: member.conversationId,
  userId: member.userId,
  lastReadMessageId: member.lastReadMessageId,
  lastReadAt: member.lastReadAt?.toISOString() ?? null,
  lastDeliveredMessageId: member.lastDeliveredMessageId,
});

/**
 * To the other person, who sees their ticks change, and to the reader's own devices, which clear
 * the unread badge.
 */
const announceReceipt = async (receipt: ReceiptDto): Promise<ReceiptDto> => {
  emitToUsers(
    await requireMembers(receipt.conversationId, receipt.userId),
    'chat:receipt',
    receipt
  );
  return receipt;
};

/**
 * Moves the user's read position forward to `messageId`. It never moves back, and never past the
 * conversation's last message, whatever id the device sends.
 */
export const markRead = async (
  userId: number,
  input: Record<string, unknown>
): Promise<ReceiptDto | null> => {
  const conversationId = parseId(input.conversationId, 'conversationId');
  const messageId = parseId(input.messageId, 'messageId');
  await requireMembers(conversationId, userId);
  limit(allowChange(userId));
  await clearMarkedUnread(conversationId, userId);

  const lastId = Number(await Message.max('id', { where: { conversationId } })) || 0;
  const target = Math.min(messageId, lastId);
  const now = new Date();

  // The "less than" in the WHERE is what keeps it moving forward only, even when two devices
  // report at once.
  const [moved] = await ConversationMember.update(
    { lastReadMessageId: target, lastReadAt: now },
    { where: { conversationId, userId, lastReadMessageId: { [Op.lt]: target } } }
  );
  if (!moved) return null;

  // What has been read has also been delivered.
  await ConversationMember.update(
    { lastDeliveredMessageId: target, lastDeliveredAt: now },
    { where: { conversationId, userId, lastDeliveredMessageId: { [Op.lt]: target } } }
  );

  // Read here, so the notification on their phone has nothing left to say.
  clearMessageNotification(userId, conversationId).catch(() => {});

  const member = await ConversationMember.findOne({ where: { conversationId, userId } });
  return member ? announceReceipt(toReceipt(member)) : null;
};

/** One of the user's devices has confirmed it received this message. */
export const markDelivered = async (
  userId: number,
  conversationId: number,
  messageId: number
): Promise<void> => {
  const [moved] = await ConversationMember.update(
    { lastDeliveredMessageId: messageId, lastDeliveredAt: new Date() },
    { where: { conversationId, userId, lastDeliveredMessageId: { [Op.lt]: messageId } } }
  );
  if (!moved) return;
  const member = await ConversationMember.findOne({ where: { conversationId, userId } });
  if (member) await announceReceipt(toReceipt(member));
};

/**
 * A device got a message by push, with no socket to confirm it on: the app's background task
 * says so here. Never past the conversation's last message from someone else.
 */
export const confirmDelivered = async (
  userId: number,
  input: Record<string, unknown>
): Promise<void> => {
  const conversationId = parseId(input.conversationId, 'conversationId');
  const messageId = parseId(input.messageId, 'messageId');
  await requireMembers(conversationId, userId);
  limit(allowChange(userId));

  const lastFromOthers =
    Number(await Message.max('id', { where: { conversationId, senderId: { [Op.ne]: userId } } })) ||
    0;
  const target = Math.min(messageId, lastFromOthers);
  if (target > 0) await markDelivered(userId, conversationId, target);
};

interface DeliveredRow {
  conversation_id: string;
  last_read_message_id: string;
  last_read_at: Date | null;
  last_delivered_message_id: string;
}

/**
 * A device has come online and is about to load its conversations, so everything sent while the
 * user was away has now reached them. One statement for all their conversations, which a model
 * update can't do: each row moves to a different message.
 */
export const markAllDelivered = async (userId: number): Promise<void> => {
  const rows = await sequelize.query<DeliveredRow>(
    `UPDATE chat_members me
     SET last_delivered_message_id = latest.id, last_delivered_at = NOW()
     FROM (
       SELECT m.conversation_id, MAX(m.id) AS id
       FROM chat_messages m
       JOIN chat_members mine ON mine.conversation_id = m.conversation_id
       WHERE mine.user_id = :userId AND m.sender_id <> :userId
       GROUP BY m.conversation_id
     ) latest
     WHERE me.user_id = :userId AND me.conversation_id = latest.conversation_id
       AND me.last_delivered_message_id < latest.id
     RETURNING me.conversation_id, me.last_read_message_id, me.last_read_at,
               me.last_delivered_message_id`,
    { replacements: { userId }, type: QueryTypes.SELECT }
  );
  await Promise.all(
    rows.map((row) =>
      announceReceipt({
        conversationId: Number(row.conversation_id),
        userId,
        lastReadMessageId: Number(row.last_read_message_id),
        lastReadAt: row.last_read_at?.toISOString() ?? null,
        lastDeliveredMessageId: Number(row.last_delivered_message_id),
      })
    )
  );
};

/** "Typing…" for the other person. Nothing is stored. */
const allowTyping = createRateLimiter({ limit: 20, windowMs: 10_000 });

export const announceTyping = async (
  userId: number,
  input: Record<string, unknown>
): Promise<void> => {
  const conversationId = parseId(input.conversationId, 'conversationId');
  if (!allowTyping(userId)) return;
  const members = await requireMembers(conversationId, userId);
  const peers = others(members, userId);
  if (peers.length === 1 && (await blockBetween(userId, peers[0]!))) return;
  emitToUsers(peers, 'chat:typing', {
    conversationId,
    userId,
    typing: input.typing === true,
  });
};
