import type { Request, Response } from 'express';
import { activityPlatform } from '@/features/auth/device';
import { ChatError } from './chat.errors';
import { asObject, parseId } from './chat.validation';
import { cancelUpload, createUpload, getAttachment } from './services/attachment.service';
import { listConversations, openDirectConversation } from './services/conversation.service';
import { setBlocked, setMuted } from './services/block.service';
import {
  clearConversation,
  setArchived,
  setMarkedUnread,
  setPinned,
} from './services/chat-list.service';
import { listStarred, setStarred } from './services/star.service';
import { listPins } from './services/pin.service';
import {
  confirmDelivered,
  listMessages,
  listShared,
  listSharedSongs,
  markRead,
  searchMessages,
  sendMessage,
} from './services/message.service';

type Handler = (req: Request, res: Response) => Promise<unknown>;

/** Runs a handler and turns a ChatError into its status and message; anything else is a 500. */
const respond =
  (handler: Handler) =>
  async (req: Request, res: Response): Promise<void> => {
    try {
      res.status(200).json(await handler(req, res));
    } catch (error) {
      if (error instanceof ChatError) {
        res.status(error.status).json({ code: error.code, message: error.message });
        return;
      }
      console.error(`${req.method} ${req.path} failed:`, error);
      res.status(500).json({ code: 'INTERNAL', message: 'Something went wrong. Try again.' });
    }
  };

export const getConversations = respond(async (req) => ({
  conversations: await listConversations(req.user!.userid),
}));

export const openConversation = respond(async (req) => ({
  conversation: await openDirectConversation(
    req.user!.userid,
    parseId(asObject(req.body).userId, 'userId')
  ),
}));

export const getMessages = respond((req) =>
  listMessages(req.user!.userid, req.params.conversationId, req.query)
);

/**
 * Devices normally send over the socket. This is for replying from a notification, which may have
 * no socket; replying there doesn't mark the conversation read.
 */
export const postMessage = respond(async (req) => ({
  message: await sendMessage(
    req.user!.userid,
    { ...asObject(req.body), conversationId: req.params.conversationId },
    { read: false, platform: activityPlatform(req.sessionUserAgent) }
  ),
}));

/** Like `postMessage`, for "Mark as read" on a notification while the app is closed. */
export const postRead = respond(async (req) => ({
  receipt: await markRead(req.user!.userid, {
    ...asObject(req.body),
    conversationId: req.params.conversationId,
  }),
}));

/** The app's background task got a message by push: the sender's tick turns into two. */
export const postDelivered = respond(async (req) => {
  await confirmDelivered(req.user!.userid, {
    ...asObject(req.body),
    conversationId: req.params.conversationId,
  });
  return { ok: true };
});

/** Somewhere to upload a file before sending it; the message then names it by its id. */
export const postAttachment = respond((req) =>
  createUpload(req.user!.userid, req.params.conversationId, asObject(req.body))
);

/** New links for a file, once the ones a device holds have run out. */
export const getAttachmentLinks = respond(async (req) => ({
  attachment: await getAttachment(req.user!.userid, req.params.attachmentId),
}));

/** A file removed before it was sent. */
export const deleteAttachment = respond(async (req) => {
  await cancelUpload(req.user!.userid, req.params.attachmentId);
  return { ok: true };
});

/** No notifications from a conversation, on any of your devices: `{ muted }`. */
export const putMuted = respond((req) =>
  setMuted(req.user!.userid, req.params.conversationId, asObject(req.body).muted)
);

/** Blocks or unblocks the other person in a conversation: `{ blocked }`. */
export const putBlocked = respond((req) =>
  setBlocked(req.user!.userid, req.params.conversationId, asObject(req.body).blocked)
);

/** Pins the conversation to the top of your list, or unpins it: `{ pinned }`. */
export const putPinned = respond((req) =>
  setPinned(req.user!.userid, req.params.conversationId, asObject(req.body).pinned)
);

/** Moves the conversation into Archived, or back: `{ archived }`. */
export const putArchived = respond((req) =>
  setArchived(req.user!.userid, req.params.conversationId, asObject(req.body).archived)
);

/** Marks the conversation unread to come back to, or clears that: `{ unread }`. */
export const putMarkedUnread = respond((req) =>
  setMarkedUnread(req.user!.userid, req.params.conversationId, asObject(req.body).unread)
);

/** Deletes the chat for you only: the other person keeps their copy. */
export const postClear = respond((req) =>
  clearConversation(req.user!.userid, req.params.conversationId)
);

/** Your starred messages, the latest starred first. */
export const getStarred = respond((req) => listStarred(req.user!.userid));

/** Stars or unstars a message: `{ starred }`. */
export const putStarred = respond((req) =>
  setStarred(req.user!.userid, req.params.messageId, asObject(req.body).starred)
);

/** Photos and videos, songs, links or files shared in the conversation: `?kind=&before=`. */
export const getShared = respond((req) =>
  listShared(req.user!.userid, req.params.conversationId, req.query)
);

/** Every song the two people shared, each once, the latest first: "Our songs". */
export const getSharedSongs = respond((req) =>
  listSharedSongs(req.user!.userid, req.params.conversationId)
);

/** The conversation's pinned messages, the latest pinned first. */
export const getPins = respond((req) => listPins(req.user!.userid, req.params.conversationId));

/** Messages in the conversation with the words in `q`, newest first. */
export const getSearch = respond((req) =>
  searchMessages(req.user!.userid, req.params.conversationId, req.query.q)
);
