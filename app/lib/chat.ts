import * as Crypto from 'expo-crypto';
import { File, UploadType } from 'expo-file-system';
import { AppState } from 'react-native';
import type { Socket } from 'socket.io-client';
import type { AttachmentKind } from '@/lib/attachments';
import { restoreChatCache, startChatCache } from '@/lib/chatCache';
import { conversationOnScreen } from '@/lib/chatScreen';
import {
  useChatStore,
  type Attachment,
  type ChatMessage,
  type Conversation,
  type ConversationSettings,
  type MessagePage,
  type Receipt,
} from '@/stores/chatStore';
import type { Song } from '@/types/song';
import { api } from '@/utils/hooks/useApi';

/**
 * Direct messages, talking to the server. Reading goes over HTTP; everything the user does goes
 * over the socket as a command that the server always answers; what happens elsewhere arrives as
 * socket events (the protocol is described in server/src/socket/chat.ts). All of it ends up in
 * the chat store, which is what screens read. The web has the same file in client/src/lib/chat.js.
 */

export const MAX_MESSAGE_LENGTH = 2000;
const PAGE_SIZE = 40;
const COMMAND_TIMEOUT_MS = 12000;
/** "Typing…" is repeated this often while the user keeps typing, and expires a little later. */
const TYPING_REPEAT_MS = 3000;
const TYPING_EXPIRES_MS = 5000;

const store = () => useChatStore.getState();

let socket: Socket | null = null;

export class ChatError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const command = async <T extends object>(event: string, payload: object): Promise<T> => {
  if (!socket?.connected) throw new ChatError('OFFLINE', "You're offline");
  let reply: ({ ok: boolean; code?: string; message?: string } & T) | undefined;
  try {
    reply = await socket.timeout(COMMAND_TIMEOUT_MS).emitWithAck(event, payload);
  } catch {
    throw new ChatError('TIMEOUT', 'No answer from the server');
  }
  if (!reply?.ok) {
    throw new ChatError(reply?.code || 'INTERNAL', reply?.message || 'Something went wrong');
  }
  return reply;
};

// ── Conversations ───────────────────────────────────────────────────────────

let conversationsRequest: { meId: number | null; promise: Promise<void> } | null = null;

/** One request at a time: a second caller waits for the one already on its way. */
export const refreshConversations = (): Promise<void> => {
  const { meId, presence } = store();
  if (conversationsRequest?.meId === meId) return conversationsRequest.promise;
  const promise = api
    .get<{ conversations: Conversation[] }>('/api/chat/conversations')
    .then(({ data }) => {
      if (store().meId === meId) store().setConversations(data.conversations, presence);
    })
    .catch((error) => console.error('Loading conversations failed:', error))
    .finally(() => {
      if (conversationsRequest?.promise === promise) conversationsRequest = null;
    });
  conversationsRequest = { meId, promise };
  return promise;
};

/** The conversation with a person, created on the server if it is the first time. */
export const openConversationWith = async (userId: number | string): Promise<Conversation> => {
  const { presence } = store();
  const { data } = await api.post<{ conversation: Conversation }>('/api/chat/conversations', {
    userId: Number(userId),
  });
  store().upsertConversation(data.conversation, presence);
  return data.conversation;
};

// ── Messages ────────────────────────────────────────────────────────────────

export const loadThread = async (conversationId: number): Promise<void> => {
  const thread = store().threads[conversationId];
  if (thread?.status === 'loading') return;
  // Reloading keeps what's on screen; only a first load shows a placeholder.
  store().setThreadStatus(conversationId, {
    status: thread?.status === 'ready' ? 'ready' : 'loading',
  });
  try {
    const { data } = await api.get<MessagePage>(
      `/api/chat/conversations/${conversationId}/messages`,
      { params: { limit: PAGE_SIZE } }
    );
    store().setLatestPage(conversationId, data);
  } catch (error) {
    console.error('Loading messages failed:', error);
    if (store().threads[conversationId]?.status !== 'ready') {
      store().setThreadStatus(conversationId, { status: 'error' });
    }
  }
};

/** Loading older messages, by conversation: a second caller waits for the one on its way. */
const olderRequests = new Map<number, Promise<void>>();

export const loadOlder = (conversationId: number, pageSize = PAGE_SIZE): Promise<void> => {
  const running = olderRequests.get(conversationId);
  if (running) return running;
  const thread = store().threads[conversationId];
  const oldest = thread?.messages.find((m) => m.id != null);
  if (!thread || thread.status !== 'ready' || !thread.hasMore || !oldest) {
    return Promise.resolve();
  }
  store().setThreadStatus(conversationId, { loadingOlder: true });
  const request = api
    .get<MessagePage>(`/api/chat/conversations/${conversationId}/messages`, {
      params: { limit: pageSize, before: oldest.id },
    })
    .then(({ data }) => store().addOlderPage(conversationId, data))
    .catch((error) => {
      console.error('Loading older messages failed:', error);
      store().setThreadStatus(conversationId, { loadingOlder: false });
    })
    .finally(() => olderRequests.delete(conversationId));
  olderRequests.set(conversationId, request);
  return request;
};

/** A jump (to a quoted message, a search result) loads history in batches. */
const JUMP_PAGE_SIZE = 100;

/**
 * Loads older messages until `messageId` is in the conversation's thread. False if it isn't
 * there to find: deleted or unavailable.
 */
export const loadUntil = async (
  conversationId: number,
  messageId: number,
  signal?: AbortSignal
): Promise<boolean> => {
  while (!signal?.aborted) {
    const thread = store().threads[conversationId];
    if (!thread || thread.status !== 'ready') return false;
    if (thread.messages.some((m) => m.id === messageId)) return true;
    const oldest = thread.messages.find((m) => m.id != null);
    // Already past where it would be: it was deleted.
    if (!thread.hasMore || !oldest || oldest.id! < messageId) {
      return false;
    }
    await loadOlder(conversationId, JUMP_PAGE_SIZE);
    const after = store().threads[conversationId]?.messages.find((m) => m.id != null);
    if (after?.id === oldest.id) return false;
  }
  return false;
};

// ── Sending ─────────────────────────────────────────────────────────────────

/** A file picked to send. `uri` may be a file:// or content:// address on this device. */
export interface PickedFile {
  key: string;
  uri: string;
  name: string;
  size: number;
  kind: AttachmentKind;
  width?: number;
  height?: number;
  durationSec?: number;
}

/** A GIF from the picker. Its size is known once the picker has shown it. */
export interface PickedGif {
  preview?: string;
  mp4?: string;

  url: string;
  width?: number;
  height?: number;
}

interface Draft {
  body: string | null;
  file?: PickedFile;
  sound?: { name: string; url: string };
  gif?: PickedGif;
  /** A shared song goes by its id; the server sends its own copy back. */
  song?: { id: string };
  replyToId: number | null;
  abort?: AbortController;
  uploadId?: string | null;
  uploaded?: boolean;
}

interface UploadTarget {
  method: 'PUT';
  url: string;
  headers: Record<string, string>;
}

/**
 * What a message being sent still needs, by clientId: its text, its file and, once uploaded,
 * the upload's id. A message with a file uploads it straight to storage first, then is sent
 * naming it.
 */
const drafts = new Map<string, Draft>();
const inFlight = new Set<string>();

/** Progress is shown in steps, so a fast upload doesn't redraw the bubble constantly. */
const PROGRESS_STEP = 0.02;

const httpError = (error: unknown, fallback: string): ChatError => {
  const response = (error as { response?: { data?: { code?: string; message?: string } } })
    ?.response;
  if (response?.data?.code) {
    return new ChatError(response.data.code, response.data.message || fallback);
  }
  return new ChatError(response ? 'INTERNAL' : 'TIMEOUT', fallback);
};

const uploadFile = async (conversationId: number, clientId: string, draft: Draft) => {
  const file = draft.file!;
  let created: { attachment: { id: string }; upload: UploadTarget };
  try {
    ({ data: created } = await api.post(`/api/chat/conversations/${conversationId}/attachments`, {
      name: file.name,
      size: file.size,
      width: file.width,
      height: file.height,
      durationSec: file.durationSec,
    }));
  } catch (error) {
    throw httpError(error, "Couldn't send the file");
  }
  draft.uploadId = created.attachment.id;

  let shown = 0;
  store().setUploadProgress(clientId, 0);
  const abort = (draft.abort = new AbortController());
  let result;
  try {
    // The type must be exactly the one in the signed link; no other is added for raw uploads.
    result = await new File(file.uri)
      .createUploadTask(created.upload.url, {
        httpMethod: created.upload.method,
        uploadType: UploadType.BINARY_CONTENT,
        headers: created.upload.headers,
        signal: abort.signal,
        onProgress: ({ bytesSent, totalBytes }) => {
          const progress = totalBytes ? bytesSent / totalBytes : 0;
          if (progress - shown < PROGRESS_STEP && progress < 1) return;
          shown = progress;
          store().setUploadProgress(clientId, progress);
        },
      })
      .uploadAsync();
  } catch {
    throw new ChatError(abort.signal.aborted ? 'CANCELLED' : 'TIMEOUT', "Couldn't upload the file");
  }
  if (result.status < 200 || result.status >= 300) {
    throw new ChatError('TIMEOUT', "Couldn't upload the file");
  }
  draft.uploaded = true;
};

/** How a send ended: stored, waiting for the connection, or refused / failed. */
export type Delivery = 'sent' | 'queued' | 'failed';

const deliver = async (conversationId: number, clientId: string): Promise<Delivery> => {
  const draft = drafts.get(clientId);
  if (!draft || inFlight.has(clientId)) return 'queued';
  inFlight.add(clientId);
  store().setPendingStatus(conversationId, clientId, 'sending');

  const send = async () => {
    if (draft.file && !draft.uploaded) await uploadFile(conversationId, clientId, draft);
    return command<{ message: ChatMessage }>('chat:send', {
      conversationId,
      clientId,
      body: draft.body,
      gif: draft.gif,
      sound: draft.sound,
      song: draft.song,
      attachmentId: draft.file ? draft.uploadId : undefined,
      replyToId: draft.replyToId,
    });
  };

  try {
    let reply;
    try {
      reply = await send();
    } catch (error) {
      // The upload ran out or was removed while waiting (offline for hours): upload it again.
      if (!(error instanceof ChatError) || error.code !== 'GONE' || !draft.file) throw error;
      draft.uploaded = false;
      draft.uploadId = null;
      reply = await send();
    }
    drafts.delete(clientId);
    store().setUploadProgress(clientId, null);
    store().receiveMessage(reply.message);
    return 'sent';
  } catch (error) {
    store().setUploadProgress(clientId, null);
    const code = error instanceof ChatError ? error.code : 'UPLOAD';
    if (code === 'CANCELLED') return 'failed';
    // Offline: it stays "sending" and goes out by itself when the connection is back. The server
    // stores a clientId once, so sending it again can't make a second copy.
    if (code !== 'OFFLINE') {
      const refused = error instanceof ChatError && code !== 'TIMEOUT';
      store().setPendingStatus(
        conversationId,
        clientId,
        'failed',
        refused ? (error as ChatError).message : null
      );
      return 'failed';
    }
    return 'queued';
  } finally {
    inFlight.delete(clientId);
  }
};

const quoteOf = (replyTo?: ChatMessage | null) =>
  replyTo && replyTo.id != null
    ? {
        id: replyTo.id,
        senderId: replyTo.senderId,
        type: replyTo.type,
        body: replyTo.body,
        hasAttachment: Boolean(replyTo.attachment),
        attachmentKind: replyTo.attachment?.kind ?? null,
        attachmentName: replyTo.attachment?.name ?? null,
        deleted: false,
      }
    : null;

/** Sends text, files or both. Each file becomes its own message; the text goes with the first. */
export const sendMessage = (
  conversationId: number,
  input: {
    sound?: { name: string; url: string };
    body?: string;
    files?: PickedFile[];
    replyTo?: ChatMessage | null;
    onTextDelivery?: (result: Delivery) => void;
  }
): void => {
  const text = input.body?.trim() || null;
  const files = input.files ?? [];
  const meId = store().meId;
  if ((!text && files.length === 0) || meId == null) return;
  setTyping(conversationId, false);

  const items: (PickedFile | null)[] = files.length ? files : [null];
  items.forEach((file, index) => {
    const clientId = Crypto.randomUUID();
    const body = index === 0 ? text : null;
    const replyTo = index === 0 ? input.replyTo : null;
    drafts.set(clientId, {
      body,
      sound: input.sound,
      file: file ?? undefined,
      replyToId: replyTo?.id ?? null,
    });

    store().addPending({
      id: null,
      sound: input.sound,
      clientId,
      conversationId,
      senderId: meId,
      type: !file ? 'text' : file.kind === 'image' ? 'image' : 'file',
      body,
      attachment: file
        ? {
            kind: file.kind,
            name: file.name,
            size: file.size,
            width: file.width,
            height: file.height,
            durationSec: file.durationSec,
            url: file.uri,
            downloadUrl: null,
          }
        : null,
      localUrl: file?.uri,
      call: null,
      replyTo: quoteOf(replyTo),
      reactions: [],
      editedAt: null,
      createdAt: new Date().toISOString(),
      status: 'sending',
    });
    const result = deliver(conversationId, clientId);
    if (!file && input.onTextDelivery) void result.then(input.onTextDelivery);
  });
};

/** A GIF goes on its own, as its own message. */
export const sendGif = (
  conversationId: number,
  gif: PickedGif,
  replyTo?: ChatMessage | null
): void => {
  const meId = store().meId;
  if (meId == null) return;
  setTyping(conversationId, false);

  const clientId = Crypto.randomUUID();
  drafts.set(clientId, { body: null, gif, replyToId: replyTo?.id ?? null });
  store().addPending({
    id: null,
    clientId,
    conversationId,
    senderId: meId,
    type: 'gif',
    body: null,
    attachment: {
      kind: 'image',
      width: gif.width,
      height: gif.height,
      url: gif.url,
      preview: gif.preview,
      mp4: gif.mp4,
      downloadUrl: null,
    },
    call: null,
    replyTo: quoteOf(replyTo),
    reactions: [],
    editedAt: null,
    createdAt: new Date().toISOString(),
    status: 'sending',
  });
  void deliver(conversationId, clientId);
};

/** The line older app versions show for a song; the server writes the same. */
const songLine = (song: Song) => {
  const artists = song.artist_map?.artists
    ?.map((artist) => artist.name)
    .slice(0, 4)
    .join(', ');
  return `🎵 ${song.name || 'A song'}${artists ? ` · ${artists}` : ''}`;
};

/**
 * Shares a song. It can be sent from anywhere in the app, so the conversation's messages are
 * loaded first if they aren't: a send waiting for the connection is kept in its thread.
 */
export const sendSong = async (
  conversationId: number,
  song: Song,
  replyTo?: ChatMessage | null
): Promise<Delivery> => {
  const meId = store().meId;
  if (meId == null || !song?.id) return 'failed';
  if (!store().threads[conversationId]) await loadThread(conversationId);
  setTyping(conversationId, false);

  const clientId = Crypto.randomUUID();
  drafts.set(clientId, {
    body: null,
    song: { id: String(song.id) },
    replyToId: replyTo?.id ?? null,
  });
  store().addPending({
    id: null,
    clientId,
    conversationId,
    senderId: meId,
    type: 'song',
    body: songLine(song),
    attachment: null,
    call: null,
    song,
    replyTo: quoteOf(replyTo),
    reactions: [],
    editedAt: null,
    createdAt: new Date().toISOString(),
    status: 'sending',
  });
  return deliver(conversationId, clientId);
};

export const retryMessage = (message: ChatMessage) =>
  deliver(message.conversationId, message.clientId);

/** Removes a message that hasn't been sent, stopping its upload and dropping what was uploaded. */
export const discardMessage = (message: ChatMessage): void => {
  const draft = drafts.get(message.clientId);
  drafts.delete(message.clientId);
  draft?.abort?.abort();
  if (draft?.uploadId) api.delete(`/api/chat/attachments/${draft.uploadId}`).catch(() => {});
  store().setUploadProgress(message.clientId, null);
  store().removePending(message.conversationId, message.clientId);
};

const flushOutbox = (): void => {
  for (const [conversationId, thread] of Object.entries(store().threads)) {
    for (const message of thread.messages) {
      if (message.id == null && message.status === 'sending') {
        void deliver(Number(conversationId), message.clientId);
      }
    }
  }
};

// ── Files ───────────────────────────────────────────────────────────────────

const refreshing = new Map<string, number>();
const REFRESH_AGAIN_AFTER_MS = 60_000;

/** Whether a file's links are about to run out, so they're renewed before they're used. */
const linksExpiring = (attachment: Attachment | null | undefined) =>
  Boolean(attachment?.expiresAt) && Date.parse(attachment!.expiresAt!) - Date.now() < 5 * 60_000;

/**
 * New links for a file whose links ran out (the app left open for hours). Asked at most once a
 * minute per file, so a file that really is gone doesn't make a request on every render.
 */
export const refreshAttachment = (message: ChatMessage): void => {
  const id = message.attachment?.id;
  if (!id || message.id == null) return;
  if (Date.now() - (refreshing.get(id) ?? 0) < REFRESH_AGAIN_AFTER_MS) return;
  refreshing.set(id, Date.now());
  api
    .get<{ attachment: Attachment }>(`/api/chat/attachments/${id}`)
    .then(({ data }) => store().replaceAttachment(message.conversationId, data.attachment))
    .catch(() => {});
};

/** The file's links, renewed first if they're about to run out. */
export const freshAttachment = async (message: ChatMessage): Promise<Attachment | null> => {
  const attachment = message.attachment;
  if (!attachment?.id || !linksExpiring(attachment)) return attachment;
  const { data } = await api.get<{ attachment: Attachment }>(
    `/api/chat/attachments/${attachment.id}`
  );
  store().replaceAttachment(message.conversationId, data.attachment);
  return data.attachment;
};

// ── Changing messages ───────────────────────────────────────────────────────

export const editMessage = async (message: ChatMessage, body: string): Promise<void> => {
  const { message: updated } = await command<{ message: ChatMessage }>('chat:edit', {
    messageId: message.id,
    body,
  });
  store().updateMessage(updated);
};

// Everyone in the conversation, this device included, hears about it through an event that also
// carries the conversation's new last message. That event is what removes it from the screen.
export const deleteMessage = (message: ChatMessage) =>
  command('chat:delete', { messageId: message.id });

/** Sets the reaction, or removes it when it is the one already chosen. */
export const toggleReaction = async (message: ChatMessage, emoji: string): Promise<void> => {
  const meId = store().meId;
  const mine = message.reactions.find((r) => meId != null && r.userIds.includes(meId))?.emoji;
  const { message: updated } = await command<{ message: ChatMessage }>('chat:react', {
    messageId: message.id,
    emoji: mine === emoji ? null : emoji,
  });
  store().updateMessage(updated);
};

// ── Read receipts and typing ────────────────────────────────────────────────

/**
 * A conversation read while the socket was down, or whose receipt got no answer. Opening the app
 * from a notification usually lands here: the screen is up before the socket has reconnected.
 */
let unsentRead: number | null = null;

/** Tells the server the user has seen the conversation up to its last message from the other person. */
export const markRead = (conversationId: number): void => {
  const state = store();
  const conversation = state.conversations.find((c) => c.id === conversationId);
  const thread = state.threads[conversationId];
  if (!conversation || !thread || state.meId == null) return;
  // Opened it again: "marked unread" has done its job, even with nothing new to read.
  if (conversation.markedUnread) setMarkedUnread(conversationId, false).catch(() => {});

  let lastSeen: ChatMessage | undefined;
  for (let i = thread.messages.length - 1; i >= 0 && !lastSeen; i--) {
    const message = thread.messages[i];
    if (message.id != null && message.senderId !== state.meId) lastSeen = message;
  }
  if (!lastSeen?.id || lastSeen.id <= conversation.myLastReadMessageId) return;

  // Marked read here only once it can be sent; otherwise the check above would stop the retry.
  if (!socket?.connected) {
    unsentRead = conversationId;
    return;
  }
  if (unsentRead === conversationId) unsentRead = null;
  state.applyReceipt({
    conversationId,
    userId: state.meId,
    lastReadMessageId: lastSeen.id,
    lastReadAt: new Date().toISOString(),
    lastDeliveredMessageId: lastSeen.id,
  });
  command('chat:read', { conversationId, messageId: lastSeen.id }).catch(() => {
    unsentRead = conversationId;
  });
};

/** After a reconnect, once the list has the server's read positions again. */
const resendRead = (): void => {
  const conversationId = unsentRead;
  unsentRead = null;
  // Only if the user is still looking at it: they may have left while it was offline.
  if (
    conversationId != null &&
    conversationOnScreen() === conversationId &&
    AppState.currentState === 'active'
  ) {
    markRead(conversationId);
  }
};

// ── Searching ───────────────────────────────────────────────────────────────

export const MIN_SEARCH_LENGTH = 2;

/** Messages in the conversation with the words in them, newest first (at most 50). */
export const searchConversation = async (
  conversationId: number,
  query: string,
  signal?: AbortSignal
): Promise<ChatMessage[]> => {
  const { data } = await api.get<{ messages: ChatMessage[] }>(
    `/api/chat/conversations/${conversationId}/search`,
    { params: { q: query }, signal }
  );
  return data.messages;
};

// ── What's been shared ──────────────────────────────────────────────────────

/** A chat info tab: photos and videos, songs, links, or files and voice messages. */
export type SharedKind = 'media' | 'songs' | 'links' | 'files';

/** A page of what's been shared in a conversation, newest first. */
export const loadShared = async (
  conversationId: number,
  kind: SharedKind,
  before?: number | null
): Promise<MessagePage> => {
  const { data } = await api.get<MessagePage>(`/api/chat/conversations/${conversationId}/shared`, {
    params: { kind, before: before ?? undefined },
  });
  return data;
};

/** A song shared in a conversation: the latest time it was, and by whom. */
export interface SharedSong {
  song: Song;
  messageId: number;
  sharedBy: number;
  sharedAt: string;
}

/** "Our songs": every song shared in the conversation, each once, the latest first. */
export const loadSharedSongs = async (conversationId: number): Promise<SharedSong[]> => {
  const { data } = await api.get<{ songs: SharedSong[] }>(
    `/api/chat/conversations/${conversationId}/songs`
  );
  return data.songs;
};

// ── Forwarding and stars ────────────────────────────────────────────────────

/**
 * Sends a copy of the message to another conversation, marked forwarded. Nothing shows in the
 * other conversation until the server has it: the user isn't looking at that one.
 */
export const forwardMessage = async (
  message: ChatMessage,
  conversationId: number
): Promise<void> => {
  if (message.id == null) return;
  const { message: copy } = await command<{ message: ChatMessage }>('chat:forward', {
    messageId: message.id,
    conversationId,
    clientId: Crypto.randomUUID(),
  });
  store().receiveMessage(copy);
};

/** Your starred messages, latest starred first; also brings the stars on messages up to date. */
export const loadStarred = async (): Promise<ChatMessage[]> => {
  const { data } = await api.get<{ messages: ChatMessage[] }>('/api/chat/starred');
  store().setStarredIds(data.messages.map((m) => m.id!).filter(Boolean));
  return data.messages;
};

/** Stars or unstars a message. Shown at once, undone on failure. */
export const setMessageStarred = async (message: ChatMessage, starred: boolean): Promise<void> => {
  if (message.id == null) return;
  store().setStarred(message.id, starred);
  try {
    await api.put(`/api/chat/messages/${message.id}/star`, { starred });
  } catch (error) {
    store().setStarred(message.id, !starred);
    throw httpError(error, starred ? "Couldn't star the message" : "Couldn't unstar the message");
  }
};

// ── Pinned messages ─────────────────────────────────────────────────────────

/** Most a conversation pins; pinning another lets go of the one pinned longest ago. */
export const MAX_PINNED_MESSAGES = 3;

interface Pins {
  conversationId: number;
  messages: ChatMessage[];
}

/** What's pinned in a conversation, for the bar at the top of the chat. */
export const loadPins = async (conversationId: number): Promise<void> => {
  try {
    const { data } = await api.get<Pins>(`/api/chat/conversations/${conversationId}/pins`);
    store().setPins(conversationId, data.messages);
  } catch (error) {
    console.error('Loading pinned messages failed:', error);
  }
};

/** Pins or unpins a message for both people. */
export const setMessagePinned = async (message: ChatMessage, pinned: boolean): Promise<void> => {
  if (message.id == null) return;
  const { pins } = await command<{ pins: Pins }>('chat:pin', { messageId: message.id, pinned });
  store().setPins(pins.conversationId, pins.messages);
};

// ── Muting and blocking ─────────────────────────────────────────────────────

/** No notifications from the conversation, on any of your devices. Shown at once, undone on failure. */
export const setMuted = async (conversationId: number, muted: boolean): Promise<void> => {
  const before = store().conversations.find((c) => c.id === conversationId)?.muted ?? false;
  store().setConversationSettings(conversationId, { muted });
  try {
    await api.put(`/api/chat/conversations/${conversationId}/mute`, { muted });
  } catch (error) {
    store().setConversationSettings(conversationId, { muted: before });
    throw httpError(error, muted ? "Couldn't mute the chat" : "Couldn't unmute the chat");
  }
};

/** Blocks or unblocks the other person in the conversation. */
export const setBlocked = async (conversationId: number, blocked: boolean): Promise<void> => {
  try {
    await api.put(`/api/chat/conversations/${conversationId}/block`, { blocked });
  } catch (error) {
    throw httpError(error, blocked ? "Couldn't block them" : "Couldn't unblock them");
  }
  store().setConversationSettings(conversationId, { blocked });
};

// ── Your list: pinned, archived, marked unread ─────────────────────────────

export const MAX_PINNED = 3;

/**
 * Changes how the conversation sits in your list. Shown at once and put back on failure; the
 * server's answer is what stays, so a refused pin (already three) leaves it unpinned.
 */
const changeListSettings = async (
  conversationId: number,
  path: string,
  body: object,
  shown: ConversationSettings,
  fallback: string
): Promise<void> => {
  const before = store().conversations.find((c) => c.id === conversationId);
  store().setConversationSettings(conversationId, shown);
  try {
    const { data } = await api.put<ConversationSettings>(
      `/api/chat/conversations/${conversationId}/${path}`,
      body
    );
    store().setConversationSettings(conversationId, data);
  } catch (error) {
    if (before) {
      store().setConversationSettings(conversationId, {
        pinnedAt: before.pinnedAt ?? null,
        archived: Boolean(before.archived),
        markedUnread: Boolean(before.markedUnread),
      });
    }
    throw httpError(error, fallback);
  }
};

export const setPinned = (conversationId: number, pinned: boolean): Promise<void> => {
  if (pinned) {
    const count = store().conversations.filter((c) => c.pinnedAt && c.id !== conversationId).length;
    if (count >= MAX_PINNED) {
      return Promise.reject(new ChatError('FORBIDDEN', `You can pin up to ${MAX_PINNED} chats`));
    }
  }
  return changeListSettings(
    conversationId,
    'pin',
    { pinned },
    pinned ? { pinnedAt: new Date().toISOString(), archived: false } : { pinnedAt: null },
    pinned ? "Couldn't pin the chat" : "Couldn't unpin the chat"
  );
};

/** Archiving also unpins, as the server does. */
export const setArchived = (conversationId: number, archived: boolean): Promise<void> =>
  changeListSettings(
    conversationId,
    'archive',
    { archived },
    archived ? { archived, pinnedAt: null } : { archived },
    archived ? "Couldn't archive the chat" : "Couldn't unarchive the chat"
  );

export const setMarkedUnread = (conversationId: number, unread: boolean): Promise<void> =>
  changeListSettings(
    conversationId,
    'unread',
    { unread },
    { markedUnread: unread },
    unread ? "Couldn't mark it unread" : "Couldn't mark it read"
  );

/**
 * Deletes the chat for you alone, on all your devices. The other person keeps their copy and
 * isn't told; the next message brings it back to your list.
 */
export const clearConversation = async (conversationId: number): Promise<void> => {
  try {
    const { data } = await api.post<ConversationSettings>(
      `/api/chat/conversations/${conversationId}/clear`
    );
    store().setConversationSettings(conversationId, data);
  } catch (error) {
    throw httpError(error, "Couldn't delete the chat");
  }
};

const typingSent = new Map<number, number>();

export const setTyping = (conversationId: number, typing: boolean): void => {
  if (!socket?.connected) return;
  const last = typingSent.get(conversationId) ?? 0;
  if (typing) {
    if (Date.now() - last < TYPING_REPEAT_MS) return;
    typingSent.set(conversationId, Date.now());
  } else {
    if (!last) return;
    typingSent.delete(conversationId);
  }
  socket.emit('chat:typing', { conversationId, typing });
};

// ── Socket ──────────────────────────────────────────────────────────────────

/**
 * Starts listening on a connected-or-connecting socket. `onIncoming` is called for each new
 * message from someone else. Returns a function that stops listening.
 */
export const bindChatSocket = (
  nextSocket: Socket,
  options: { userId: number; onIncoming?: (message: ChatMessage) => void }
): (() => void) => {
  const { userId, onIncoming } = options;
  socket = nextSocket;
  store().setMe(userId);
  void restoreChatCache(userId);
  const stopCache = startChatCache(userId);

  const typingTimers = new Map<number, ReturnType<typeof setTimeout>>();
  const clearTypingTimer = (conversationId: number) => {
    const timer = typingTimers.get(conversationId);
    if (timer) clearTimeout(timer);
    typingTimers.delete(conversationId);
  };

  const onMessage = (payload?: { message?: ChatMessage }, confirm?: unknown) => {
    // Tells the server a device has it: the sender's tick turns into two.
    if (typeof confirm === 'function') confirm();
    const message = payload?.message;
    if (!message) return;

    const known = store().receiveMessage(message);
    if (!known) void refreshConversations();
    if (message.senderId !== userId) {
      clearTypingTimer(message.conversationId);
      onIncoming?.(message);
    }
  };

  const onUpdated = (payload?: { message?: ChatMessage }) => {
    if (payload?.message) store().updateMessage(payload.message);
  };
  const onDeleted = (payload?: {
    conversationId: number;
    messageId: number;
    lastMessage: ChatMessage | null;
  }) => {
    if (payload) store().removeMessage(payload);
  };
  const onReceipt = (receipt?: Receipt) => {
    if (receipt) store().applyReceipt(receipt);
  };
  const onStarred = (payload?: { messageId?: number; starred?: boolean }) => {
    if (payload?.messageId) store().setStarred(payload.messageId, Boolean(payload.starred));
  };
  const onSettings = (payload?: ConversationSettings & { conversationId?: number }) => {
    if (payload?.conversationId) store().setConversationSettings(payload.conversationId, payload);
  };
  const onPins = (payload?: { conversationId?: number; messages?: ChatMessage[] }) => {
    if (payload?.conversationId && Array.isArray(payload.messages)) {
      store().setPins(payload.conversationId, payload.messages);
    }
  };
  const onPresence = (payload?: {
    userId: number;
    online: boolean;
    lastSeenAt?: string | null;
  }) => {
    if (payload) store().setPresence(payload.userId, payload.online, payload.lastSeenAt);
  };

  const onTyping = (payload?: { conversationId?: number; typing?: boolean }) => {
    const conversationId = payload?.conversationId;
    if (!conversationId) return;
    clearTypingTimer(conversationId);
    store().setTyping(conversationId, Boolean(payload?.typing));
    if (payload?.typing) {
      typingTimers.set(
        conversationId,
        setTimeout(() => store().setTyping(conversationId, false), TYPING_EXPIRES_MS)
      );
    }
  };

  // On every connection, the first included: events may have been missed while it was down.
  const onConnect = () => {
    typingSent.clear();
    const { activeId } = store();
    void Promise.all([refreshConversations(), activeId ? loadThread(activeId) : null]).then(
      resendRead
    );
    if (activeId) void loadPins(activeId);
    flushOutbox();
  };

  const listeners: Record<string, (...args: any[]) => void> = {
    connect: onConnect,
    'chat:message': onMessage,
    'chat:message:updated': onUpdated,
    'chat:message:deleted': onDeleted,
    'chat:receipt': onReceipt,
    'chat:typing': onTyping,
    'presence:update': onPresence,
    'chat:settings': onSettings,
    'chat:starred': onStarred,
    'chat:pins': onPins,
  };
  for (const [event, listener] of Object.entries(listeners)) nextSocket.on(event, listener);

  // The list shouldn't wait for the socket, which may be slow to connect or blocked.
  void refreshConversations();
  loadStarred().catch(() => {});
  if (nextSocket.connected) onConnect();

  return () => {
    for (const [event, listener] of Object.entries(listeners)) nextSocket.off(event, listener);
    stopCache();
    typingTimers.forEach(clearTimeout);
    if (socket === nextSocket) socket = null;
  };
};

/** On sign-out: nothing of the last user's conversations stays in memory. */
export const resetChat = (): void => {
  drafts.forEach((draft) => draft.abort?.abort());
  drafts.clear();
  refreshing.clear();
  inFlight.clear();
  typingSent.clear();
  unsentRead = null;
  store().reset();
};
