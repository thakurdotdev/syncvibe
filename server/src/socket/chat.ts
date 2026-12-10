import type { AuthenticatedSocket } from './types';
import type { SocketIdentity } from './auth';
import { ChatError } from '@/features/chat/chat.errors';
import { asObject } from '@/features/chat/chat.validation';
import {
  announceTyping,
  deleteMessage,
  editMessage,
  forwardMessage,
  markRead,
  sendMessage,
  setReaction,
} from '@/features/chat/services/message.service';
import { setMessagePinned } from '@/features/chat/services/pin.service';

/**
 * What devices ask for. Every command is answered through its acknowledgement with
 * `{ ok: true, ... }` or `{ ok: false, code, message }`, and who is asking always comes from the
 * socket's session, never from the payload.
 *
 *   chat:send    { conversationId, clientId, body?, attachmentId?, replyToId? } → { message }
 *                (attachmentId: from POST /api/chat/conversations/:id/attachments, once uploaded;
 *                or, instead of body and file, gif: { url, width?, height? } or song: { id })
 *   chat:forward { messageId, conversationId, clientId }                     → { message }
 *   chat:edit    { messageId, body }                                         → { message }
 *   chat:delete  { messageId }                                               → { conversationId, messageId }
 *   chat:react   { messageId, emoji | null }                                 → { message }
 *   chat:pin     { messageId, pinned }                                       → { pins }
 *                (pins: { conversationId, messages }, the latest pinned first)
 *   chat:read    { conversationId, messageId }                               → { receipt }
 *   chat:typing  { conversationId, typing }                                  (no answer)
 *
 * What the server sends back to everyone is listed in features/chat/chat.realtime.
 */

type Command = (
  userId: number,
  payload: Record<string, unknown>,
  identity: SocketIdentity
) => Promise<object>;

const COMMANDS: Record<string, Command> = {
  'chat:send': async (userId, payload, { platform }) => ({
    message: await sendMessage(userId, payload, { platform }),
  }),
  'chat:edit': async (userId, payload) => ({ message: await editMessage(userId, payload) }),
  'chat:forward': async (userId, payload, { platform }) => ({
    message: await forwardMessage(userId, payload, platform),
  }),
  'chat:delete': (userId, payload) => deleteMessage(userId, payload),
  'chat:react': async (userId, payload) => ({ message: await setReaction(userId, payload) }),
  'chat:pin': async (userId, payload) => ({ pins: await setMessagePinned(userId, payload) }),
  'chat:read': async (userId, payload) => ({ receipt: await markRead(userId, payload) }),
};

export const setupChatHandlers = (socket: AuthenticatedSocket): void => {
  const identity = (): SocketIdentity | undefined => socket.data.identity;

  for (const [event, command] of Object.entries(COMMANDS)) {
    socket.on(event, async (payload: unknown, acknowledge: unknown) => {
      const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
      const who = identity();
      if (!who) {
        reply({ ok: false, code: 'UNAUTHENTICATED', message: 'Sign in again to use messages' });
        return;
      }

      try {
        reply({ ok: true, ...(await command(who.userId, asObject(payload), who)) });
      } catch (error) {
        if (error instanceof ChatError) {
          reply({ ok: false, code: error.code, message: error.message });
          return;
        }
        console.error(`${event} failed:`, error);
        reply({ ok: false, code: 'INTERNAL', message: 'Something went wrong. Try again.' });
      }
    });
  }

  socket.on('chat:typing', (payload: unknown) => {
    const who = identity();
    if (!who) return;
    announceTyping(who.userId, asObject(payload)).catch((error) => {
      if (!(error instanceof ChatError)) console.error('chat:typing failed:', error);
    });
  });
};
