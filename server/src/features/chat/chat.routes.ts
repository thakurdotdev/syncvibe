import { Router } from 'express';
import { authMiddleware } from '@/middleware/auth.middleware';
import {
  deleteAttachment,
  getAttachmentLinks,
  getConversations,
  getMessages,
  getPins,
  getShared,
  getSharedSongs,
  openConversation,
  postAttachment,
  postClear,
  postMessage,
  postDelivered,
  postRead,
  getSearch,
  getStarred,
  putArchived,
  putBlocked,
  putMarkedUnread,
  putMuted,
  putPinned,
  putStarred,
} from './chat.controller';

/**
 * Reading over HTTP; sending, editing, deleting, reacting and read receipts go over the socket
 * (see socket/chat), which also carries everything that happens to other devices. Sending and
 * reading are also here for notification actions, which run with no socket. Files are uploaded
 * straight to storage with a link from here, then sent over the socket by their id.
 */
export const chatRouter: Router = Router();

chatRouter.get('/chat/conversations', authMiddleware, getConversations);
chatRouter.post('/chat/conversations', authMiddleware, openConversation);
chatRouter.get('/chat/conversations/:conversationId/messages', authMiddleware, getMessages);
chatRouter.get('/chat/conversations/:conversationId/search', authMiddleware, getSearch);
chatRouter.get('/chat/conversations/:conversationId/pins', authMiddleware, getPins);
chatRouter.get('/chat/conversations/:conversationId/shared', authMiddleware, getShared);
chatRouter.get('/chat/conversations/:conversationId/songs', authMiddleware, getSharedSongs);
chatRouter.post('/chat/conversations/:conversationId/messages', authMiddleware, postMessage);
chatRouter.post('/chat/conversations/:conversationId/read', authMiddleware, postRead);
chatRouter.post('/chat/conversations/:conversationId/delivered', authMiddleware, postDelivered);
chatRouter.put('/chat/conversations/:conversationId/mute', authMiddleware, putMuted);
chatRouter.put('/chat/conversations/:conversationId/block', authMiddleware, putBlocked);
chatRouter.put('/chat/conversations/:conversationId/pin', authMiddleware, putPinned);
chatRouter.put('/chat/conversations/:conversationId/archive', authMiddleware, putArchived);
chatRouter.put('/chat/conversations/:conversationId/unread', authMiddleware, putMarkedUnread);
chatRouter.post('/chat/conversations/:conversationId/clear', authMiddleware, postClear);
chatRouter.get('/chat/starred', authMiddleware, getStarred);
chatRouter.put('/chat/messages/:messageId/star', authMiddleware, putStarred);
chatRouter.post('/chat/conversations/:conversationId/attachments', authMiddleware, postAttachment);
chatRouter.get('/chat/attachments/:attachmentId', authMiddleware, getAttachmentLinks);
chatRouter.delete('/chat/attachments/:attachmentId', authMiddleware, deleteAttachment);
