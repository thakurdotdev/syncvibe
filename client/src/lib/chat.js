import axios from 'axios';
import { useChatStore } from '@/stores/chatStore';
import { prepareFile } from '@/lib/attachments';

/**
 * Direct messages, talking to the server. Reading goes over HTTP; everything the user does goes
 * over the socket as a command that the server always answers; what happens elsewhere arrives as
 * socket events (the protocol is described in server/src/socket/chat.ts). All of it ends up in
 * the chat store, which is what screens read.
 */

export const MAX_MESSAGE_LENGTH = 2000;
const PAGE_SIZE = 40;
const COMMAND_TIMEOUT_MS = 12000;
/** "Typing…" is repeated this often while the user keeps typing, and expires a little later. */
const TYPING_REPEAT_MS = 3000;
const TYPING_EXPIRES_MS = 5000;

const http = axios.create({
  baseURL: `${import.meta.env.VITE_API_URL}/api/chat`,
  withCredentials: true,
});

const store = () => useChatStore.getState();

let socket = null;

export class ChatError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Whether trying again later could work, as opposed to the server having said no. */
const isTemporary = (error) => error.code === 'OFFLINE' || error.code === 'TIMEOUT';

const command = async (event, payload) => {
  if (!socket?.connected) throw new ChatError('OFFLINE', "You're offline");
  let reply;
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

export const newClientId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random()
    .toString(36)
    .slice(2, 12)}`;

// ── Conversations ───────────────────────────────────────────────────────────

let conversationsRequest = null;

/** One request at a time: a second caller waits for the one already on its way. */
export const refreshConversations = () => {
  const { meId, presence } = store();
  if (conversationsRequest?.meId === meId) return conversationsRequest.promise;
  const promise = http
    .get('/conversations')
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
export const openConversationWith = async (userId) => {
  const { presence } = store();
  const { data } = await http.post('/conversations', { userId });
  store().upsertConversation(data.conversation, presence);
  return data.conversation;
};

// ── Messages ────────────────────────────────────────────────────────────────

export const loadThread = async (conversationId) => {
  const thread = store().threads[conversationId];
  if (thread?.status === 'loading') return;
  // Reloading keeps what's on screen; only a first load shows a placeholder.
  store().setThreadStatus(conversationId, {
    status: thread?.status === 'ready' ? 'ready' : 'loading',
  });
  try {
    const { data } = await http.get(`/conversations/${conversationId}/messages`, {
      params: { limit: PAGE_SIZE },
    });
    store().setLatestPage(conversationId, data);
  } catch (error) {
    console.error('Loading messages failed:', error);
    if (store().threads[conversationId]?.status !== 'ready') {
      store().setThreadStatus(conversationId, { status: 'error' });
    }
  }
};

/** Loading older messages, by conversation: a second caller waits for the one on its way. */
const olderRequests = new Map();

export const loadOlder = (conversationId, pageSize = PAGE_SIZE) => {
  const running = olderRequests.get(conversationId);
  if (running) return running;
  const thread = store().threads[conversationId];
  const oldest = thread?.messages.find((m) => m.id != null);
  if (!thread || thread.status !== 'ready' || !thread.hasMore || !oldest) {
    return Promise.resolve();
  }
  store().setThreadStatus(conversationId, { loadingOlder: true });
  const request = http
    .get(`/conversations/${conversationId}/messages`, {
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
export const loadUntil = async (conversationId, messageId, signal) => {
  while (!signal?.aborted) {
    const thread = store().threads[conversationId];
    if (!thread || thread.status !== 'ready') return false;
    if (thread.messages.some((m) => m.id === messageId)) return true;
    const oldest = thread.messages.find((m) => m.id != null);
    // Already past where it would be: it was deleted.
    if (!thread.hasMore || !oldest || oldest.id < messageId) {
      return false;
    }
    await loadOlder(conversationId, JUMP_PAGE_SIZE);
    const after = store().threads[conversationId]?.messages.find((m) => m.id != null);
    if (after?.id === oldest.id) return false;
  }
  return false;
};

// ── Sending ─────────────────────────────────────────────────────────────────

/**
 * What a message being sent still needs, by clientId: its text, its file and, once uploaded,
 * the upload's id. A message with a file uploads it straight to storage first, then is sent
 * naming it.
 */
const drafts = new Map();
const inFlight = new Set();

/** Progress is shown in steps, so a fast upload doesn't redraw the bubble hundreds of times. */
const PROGRESS_STEP = 0.02;

const httpError = (error, fallback) => {
  const data = error?.response?.data;
  if (data?.code) return new ChatError(data.code, data.message || fallback);
  return new ChatError(error?.response ? 'INTERNAL' : 'TIMEOUT', fallback);
};

/** Uploads the file to the address the server signed for it, reporting how far it has got. */
const putFile = (upload, file, onProgress, signal) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(upload.method || 'PUT', upload.url);
    for (const [name, value] of Object.entries(upload.headers || {})) {
      xhr.setRequestHeader(name, value);
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new ChatError('TIMEOUT', "Couldn't upload the file"));
    xhr.onerror = () => reject(new ChatError('TIMEOUT', "Couldn't upload the file"));
    xhr.onabort = () => reject(new ChatError('CANCELLED', 'Cancelled'));
    signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(file);
  });

const uploadFile = async (conversationId, clientId, draft) => {
  const { file, meta } = draft;
  let created;
  try {
    ({ data: created } = await http.post(`/conversations/${conversationId}/attachments`, {
      name: file.name,
      size: file.size,
      ...meta,
    }));
  } catch (error) {
    throw httpError(error, "Couldn't send the file");
  }
  draft.uploadId = created.attachment.id;

  let shown = 0;
  store().setUploadProgress(clientId, 0);
  await putFile(
    created.upload,
    file,
    (progress) => {
      if (progress - shown < PROGRESS_STEP && progress < 1) return;
      shown = progress;
      store().setUploadProgress(clientId, progress);
    },
    draft.abort.signal
  );
  draft.uploaded = true;
};

/**
 * How a send ended: 'sent', 'queued' (waiting for the connection) or 'failed'.
 * @returns {Promise<'sent' | 'queued' | 'failed'>}
 */
const deliver = async (conversationId, clientId) => {
  const draft = drafts.get(clientId);
  if (!draft || inFlight.has(clientId)) return 'queued';
  inFlight.add(clientId);
  store().setPendingStatus(conversationId, clientId, 'sending');

  const send = async () => {
    if (draft.file && !draft.uploaded) {
      if (draft.abort.signal.aborted) draft.abort = new AbortController();
      await uploadFile(conversationId, clientId, draft);
    }
    return command('chat:send', {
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
      if (error.code !== 'GONE' || !draft.file) throw error;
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
    if (error.code === 'CANCELLED') return 'failed';
    // Offline: it stays "sending" and goes out by itself when the connection is back. The server
    // stores a clientId once, so sending it again can't make a second copy.
    if (error.code !== 'OFFLINE') {
      store().setPendingStatus(
        conversationId,
        clientId,
        'failed',
        isTemporary(error) || !(error instanceof ChatError) ? null : error.message
      );
      return 'failed';
    }
    return 'queued';
  } finally {
    inFlight.delete(clientId);
  }
};

const quoteOf = (replyTo) =>
  replyTo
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

const addPending = (
  conversationId,
  clientId,
  { type, body, attachment, localUrl, replyTo, song = null, sound }
) =>
  store().addPending({
    id: null,
    clientId,
    conversationId,
    senderId: store().meId,
    type: type ?? (!attachment ? 'text' : attachment.kind === 'image' ? 'image' : 'file'),
    body,
    attachment,
    localUrl,
    sound,
    call: null,
    song,
    replyTo: quoteOf(replyTo),
    reactions: [],
    editedAt: null,
    createdAt: new Date().toISOString(),
    status: 'sending',
  });

/** A GIF from the picker (`{ url, width?, height? }`) goes on its own, as its own message. */
export const sendGif = (conversationId, gif, replyTo) => {
  setTyping(conversationId, false);
  const clientId = newClientId();
  drafts.set(clientId, { body: null, gif, replyToId: replyTo?.id ?? null });
  addPending(conversationId, clientId, {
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
    replyTo,
  });
  void deliver(conversationId, clientId);
};

/** The line older app versions show for a song; the server writes the same. */
const songLine = (song) => {
  const artists = song.artist_map?.artists
    ?.map((artist) => artist.name)
    .slice(0, 4)
    .join(', ');
  return `🎵 ${song.name || 'A song'}${artists ? ` · ${artists}` : ''}`;
};

/**
 * Shares a song. It can be sent from anywhere on the site, so the conversation's messages are
 * loaded first if they aren't: a send waiting for the connection is kept in its thread.
 * @returns {Promise<'sent' | 'queued' | 'failed'>}
 */
export const sendSong = async (conversationId, song, replyTo) => {
  if (store().meId == null || !song?.id) return 'failed';
  if (!store().threads[conversationId]) await loadThread(conversationId);
  setTyping(conversationId, false);
  const clientId = newClientId();
  drafts.set(clientId, {
    body: null,
    song: { id: String(song.id) },
    replyToId: replyTo?.id ?? null,
  });
  addPending(conversationId, clientId, {
    type: 'song',
    body: songLine(song),
    attachment: null,
    song,
    replyTo,
  });
  return deliver(conversationId, clientId);
};

/**
 * Sends text, files or both. Each file becomes its own message; the text goes with the first.
 * `files` are `{ file, kind, durationSec? }` that passed `checkFile`; `durationSec` is for a
 * recording whose file doesn't say how long it is.
 */
export const sendMessage = async (
  conversationId,
  { body, files = [], replyTo, onTextDelivery, sound }
) => {
  let text = body?.trim() || null;
  if (!text && files.length === 0) return;
  setTyping(conversationId, false);

  if (files.length === 0) {
    const clientId = newClientId();
    drafts.set(clientId, { body: text, sound, replyToId: replyTo?.id ?? null });
    addPending(conversationId, clientId, { body: text, sound, attachment: null, replyTo });
    const result = deliver(conversationId, clientId);
    if (onTextDelivery) void result.then(onTextDelivery);
    return;
  }

  // Shown at once, in order; measuring and shrinking happen while they're already on screen.
  const pending = files.map(({ file, kind, durationSec }, index) => {
    const clientId = newClientId();
    const localUrl =
      kind === 'image' || kind === 'video' || kind === 'audio'
        ? URL.createObjectURL(file)
        : undefined;
    const caption = index === 0 ? text : null;
    addPending(conversationId, clientId, {
      body: caption,
      attachment: {
        kind,
        name: file.name,
        size: file.size,
        mime: file.type,
        url: localUrl ?? null,
        downloadUrl: null,
      },
      localUrl,
      replyTo: index === 0 ? replyTo : null,
    });
    return {
      clientId,
      file,
      kind,
      durationSec,
      caption,
      replyToId: index === 0 ? (replyTo?.id ?? null) : null,
    };
  });
  text = null;

  for (const item of pending) {
    const prepared = await prepareFile(item.file, item.kind);
    const { file, ...meta } = prepared;
    // A recording made in the browser has no length in its file; the recorder knows it.
    if (!meta.durationSec && item.durationSec) meta.durationSec = item.durationSec;
    drafts.set(item.clientId, {
      body: item.caption,
      file,
      meta,
      replyToId: item.replyToId,
      abort: new AbortController(),
      uploadId: null,
      uploaded: false,
    });
    if (meta.width || meta.durationSec) {
      store().patchPendingAttachment(conversationId, item.clientId, {
        width: meta.width,
        height: meta.height,
        durationSec: meta.durationSec,
        size: file.size,
      });
    }
    void deliver(conversationId, item.clientId);
  }
};

export const retryMessage = (message) => deliver(message.conversationId, message.clientId);

/** Removes a message that hasn't been sent, stopping its upload and dropping what was uploaded. */
export const discardMessage = (message) => {
  const draft = drafts.get(message.clientId);
  drafts.delete(message.clientId);
  draft?.abort?.abort();
  if (draft?.uploadId) http.delete(`/attachments/${draft.uploadId}`).catch(() => {});
  store().setUploadProgress(message.clientId, null);
  store().removePending(message.conversationId, message.clientId);
};

const flushOutbox = () => {
  for (const [conversationId, thread] of Object.entries(store().threads)) {
    for (const message of thread.messages) {
      if (message.id == null && message.status === 'sending') {
        void deliver(Number(conversationId), message.clientId);
      }
    }
  }
};

// ── Files ───────────────────────────────────────────────────────────────────

const refreshing = new Map();
const REFRESH_AGAIN_AFTER_MS = 60_000;

/**
 * New links for a file whose links ran out (a tab left open for hours). Asked at most once a
 * minute per file, so a file that really is gone doesn't make a request on every render.
 */
export const refreshAttachment = (message) => {
  const id = message?.attachment?.id;
  if (!id || message.id == null) return;
  if (Date.now() - (refreshing.get(id) ?? 0) < REFRESH_AGAIN_AFTER_MS) return;
  refreshing.set(id, Date.now());
  http
    .get(`/attachments/${id}`)
    .then(({ data }) => store().replaceAttachment(message.conversationId, data.attachment))
    .catch(() => {});
};

/** Whether a file's links are about to run out, so they're renewed before they're used. */
export const linksExpiring = (attachment) =>
  Boolean(attachment?.expiresAt) && Date.parse(attachment.expiresAt) - Date.now() < 5 * 60_000;

/** The file's links, renewed first if they're about to run out. */
export const freshAttachment = async (message) => {
  const attachment = message.attachment;
  if (!attachment?.id || !linksExpiring(attachment)) return attachment;
  const { data } = await http.get(`/attachments/${attachment.id}`);
  store().replaceAttachment(message.conversationId, data.attachment);
  return data.attachment;
};

const clickLink = (href, download) => {
  const link = document.createElement('a');
  link.href = href;
  link.rel = 'noopener';
  if (download) link.download = download;
  document.body.appendChild(link);
  link.click();
  link.remove();
};

/**
 * Saves a file under its name. The download link answers "save as", so the page stays where it
 * is. Photos from before files moved to R2 have no such link and are fetched instead.
 */
export const downloadAttachment = async (message) => {
  try {
    const attachment = await freshAttachment(message);
    if (attachment?.downloadUrl) {
      clickLink(attachment.downloadUrl);
      return;
    }
    if (!attachment?.url) throw new Error('No file');
    const blob = await (await fetch(attachment.url)).blob();
    const url = URL.createObjectURL(blob);
    clickLink(
      url,
      `photo-${message.id}.${(blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`
    );
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch {
    throw new ChatError('INTERNAL', "Couldn't download the file");
  }
};

// ── Changing messages ───────────────────────────────────────────────────────

export const editMessage = async (message, body) => {
  const { message: updated } = await command('chat:edit', { messageId: message.id, body });
  store().updateMessage(updated);
};

// Everyone in the conversation, this device included, hears about it through an event that also
// carries the conversation's new last message. That event is what removes it from the screen.
export const deleteMessage = (message) => command('chat:delete', { messageId: message.id });

/** Sets the reaction, or removes it when it is the one already chosen. */
export const toggleReaction = async (message, emoji) => {
  const meId = store().meId;
  const mine = message.reactions.find((r) => r.userIds.includes(meId))?.emoji;
  const { message: updated } = await command('chat:react', {
    messageId: message.id,
    emoji: mine === emoji ? null : emoji,
  });
  store().updateMessage(updated);
};

// ── Read receipts and typing ────────────────────────────────────────────────

/** A conversation read while the socket was down, or whose receipt got no answer. */
let unsentRead = null;

/** Tells the server the user has seen the conversation up to its last message from the other person. */
export const markRead = (conversationId) => {
  const state = store();
  const conversation = state.conversations.find((c) => c.id === conversationId);
  const thread = state.threads[conversationId];
  if (!conversation || !thread) return;
  // Opened it again: "marked unread" has done its job, even with nothing new to read.
  if (conversation.markedUnread) setMarkedUnread(conversationId, false).catch(() => {});

  const lastSeen = thread.messages.findLast((m) => m.id != null && m.senderId !== state.meId);
  if (!lastSeen || lastSeen.id <= conversation.myLastReadMessageId) return;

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
const resendRead = () => {
  const conversationId = unsentRead;
  unsentRead = null;
  // Only if the user is still looking at it: they may have left while it was offline.
  if (
    conversationId != null &&
    store().activeId === conversationId &&
    document.visibilityState === 'visible' &&
    document.hasFocus()
  ) {
    markRead(conversationId);
  }
};

// ── Searching ───────────────────────────────────────────────────────────────

export const MIN_SEARCH_LENGTH = 2;

/** Messages in the conversation with the words in them, newest first (at most 50). */
export const searchConversation = async (conversationId, query, signal) => {
  const { data } = await http.get(`/conversations/${conversationId}/search`, {
    params: { q: query },
    signal,
  });
  return data.messages;
};

// ── Forwarding and stars ────────────────────────────────────────────────────

/**
 * Sends a copy of the message to another conversation, marked forwarded. Nothing shows in the
 * other conversation until the server has it: the user isn't looking at that one.
 */
export const forwardMessage = async (message, conversationId) => {
  if (message.id == null) return;
  const { message: copy } = await command('chat:forward', {
    messageId: message.id,
    conversationId,
    clientId: newClientId(),
  });
  store().receiveMessage(copy);
};

/** Your starred messages, latest starred first; also brings the stars on messages up to date. */
export const loadStarred = async () => {
  const { data } = await http.get('/starred');
  store().setStarredIds(data.messages.map((m) => m.id).filter(Boolean));
  return data.messages;
};

/** Stars or unstars a message. Shown at once, undone on failure. */
export const setMessageStarred = async (message, starred) => {
  if (message.id == null) return;
  store().setStarred(message.id, starred);
  try {
    await http.put(`/messages/${message.id}/star`, { starred });
  } catch (error) {
    store().setStarred(message.id, !starred);
    throw httpError(error, starred ? "Couldn't star the message" : "Couldn't unstar the message");
  }
};

// ── What's been shared ──────────────────────────────────────────────────────

/**
 * A page of what's been shared in a conversation, newest first: `kind` is 'media', 'songs',
 * 'links' or 'files' (voice messages among them).
 */
export const loadShared = async (conversationId, kind, before) => {
  const { data } = await http.get(`/conversations/${conversationId}/shared`, {
    params: { kind, before: before ?? undefined },
  });
  return data;
};

/**
 * "Our songs": every song shared in the conversation, each once, the latest first, as
 * `{ song, messageId, sharedBy, sharedAt }`.
 */
export const loadSharedSongs = async (conversationId) => {
  const { data } = await http.get(`/conversations/${conversationId}/songs`);
  return data.songs;
};

// ── Pinned messages ─────────────────────────────────────────────────────────

/** Most a conversation pins; pinning another lets go of the one pinned longest ago. */
export const MAX_PINNED_MESSAGES = 3;

/** What's pinned in a conversation, for the bar at the top of the chat. */
export const loadPins = async (conversationId) => {
  try {
    const { data } = await http.get(`/conversations/${conversationId}/pins`);
    store().setPins(conversationId, data.messages);
  } catch (error) {
    console.error('Loading pinned messages failed:', error);
  }
};

/** Pins or unpins a message for both people. */
export const setMessagePinned = async (message, pinned) => {
  if (message.id == null) return;
  const { pins } = await command('chat:pin', { messageId: message.id, pinned });
  store().setPins(pins.conversationId, pins.messages);
};

// ── Muting and blocking ─────────────────────────────────────────────────────

/** No notifications from the conversation, on any of your devices. Shown at once, undone on failure. */
export const setMuted = async (conversationId, muted) => {
  const before = store().conversations.find((c) => c.id === conversationId)?.muted ?? false;
  store().setConversationSettings(conversationId, { muted });
  try {
    await http.put(`/conversations/${conversationId}/mute`, { muted });
  } catch (error) {
    store().setConversationSettings(conversationId, { muted: before });
    throw httpError(error, muted ? "Couldn't mute the chat" : "Couldn't unmute the chat");
  }
};

/** Blocks or unblocks the other person in the conversation. */
export const setBlocked = async (conversationId, blocked) => {
  try {
    await http.put(`/conversations/${conversationId}/block`, { blocked });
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
const changeListSettings = async (conversationId, path, body, shown, fallback) => {
  const before = store().conversations.find((c) => c.id === conversationId);
  store().setConversationSettings(conversationId, shown);
  try {
    const { data } = await http.put(`/conversations/${conversationId}/${path}`, body);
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

export const setPinned = (conversationId, pinned) => {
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
export const setArchived = (conversationId, archived) =>
  changeListSettings(
    conversationId,
    'archive',
    { archived },
    archived ? { archived, pinnedAt: null } : { archived },
    archived ? "Couldn't archive the chat" : "Couldn't unarchive the chat"
  );

export const setMarkedUnread = (conversationId, unread) =>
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
export const clearConversation = async (conversationId) => {
  try {
    const { data } = await http.post(`/conversations/${conversationId}/clear`);
    store().setConversationSettings(conversationId, data);
  } catch (error) {
    throw httpError(error, "Couldn't delete the chat");
  }
};

const typingSent = new Map();

export const setTyping = (conversationId, typing) => {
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
export const bindChatSocket = (nextSocket, { userId, onIncoming }) => {
  socket = nextSocket;
  store().setMe(userId);

  const typingTimers = new Map();
  const clearTypingTimer = (conversationId) => {
    clearTimeout(typingTimers.get(conversationId));
    typingTimers.delete(conversationId);
  };

  const onMessage = (payload, confirm) => {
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

  const onUpdated = (payload) => payload?.message && store().updateMessage(payload.message);
  const onDeleted = (payload) => payload && store().removeMessage(payload);
  const onReceipt = (receipt) => receipt && store().applyReceipt(receipt);
  const onPresence = (payload) =>
    payload && store().setPresence(payload.userId, payload.online, payload.lastSeenAt);
  const onStarred = (payload) =>
    payload?.messageId && store().setStarred(payload.messageId, Boolean(payload.starred));
  const onSettings = (payload) =>
    payload?.conversationId && store().setConversationSettings(payload.conversationId, payload);
  const onPins = (payload) =>
    payload?.conversationId &&
    Array.isArray(payload.messages) &&
    store().setPins(payload.conversationId, payload.messages);

  const onTyping = ({ conversationId, typing } = {}) => {
    if (!conversationId) return;
    clearTypingTimer(conversationId);
    store().setTyping(conversationId, Boolean(typing));
    if (typing) {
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

  const listeners = {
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
    typingTimers.forEach(clearTimeout);
    if (socket === nextSocket) socket = null;
  };
};

/** On sign-out: nothing of the last user's conversations stays in memory. */
export const resetChat = () => {
  drafts.forEach((draft) => draft.abort?.abort());
  drafts.clear();
  refreshing.clear();
  inFlight.clear();
  typingSent.clear();
  unsentRead = null;
  store().reset();
};
