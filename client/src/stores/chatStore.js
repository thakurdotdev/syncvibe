import { create } from 'zustand';
import { attachmentLabel } from '@/lib/attachments';

/**
 * Everything the app knows about direct messages. Only this file changes that state; lib/chat
 * talks to the server and calls these actions. The app has the same store in
 * app/stores/chatStore.ts: change them together.
 *
 * A message waiting to be sent sits in its thread like any other, with `id: null` and a
 * `status` of 'sending' or 'failed'. Its `clientId` stays the same once the server has it, so
 * that is what lists use as a key.
 */

const EMPTY_THREAD = { messages: [], hasMore: false, status: 'idle', loadingOlder: false };

const activityTime = (conversation) =>
  Date.parse(conversation.lastMessageAt || conversation.createdAt) || 0;

const pinTime = (conversation) =>
  conversation.pinnedAt ? Date.parse(conversation.pinnedAt) || 1 : 0;

/** Pinned first, the latest pinned on top; then the most recent. The server sorts the same. */
const presenceOfPeer = (peer) => ({
  online: peer.online,
  lastSeenAt: peer.lastSeenAt ?? null,
});

const mergePeerReceipt = (fresh, current) => {
  if (!current) return fresh;
  const read = Math.max(fresh.peerLastReadMessageId, current.peerLastReadMessageId);
  const delivered = Math.max(fresh.peerLastDeliveredMessageId, current.peerLastDeliveredMessageId);
  if (read === fresh.peerLastReadMessageId && delivered === fresh.peerLastDeliveredMessageId)
    return fresh;
  return {
    ...fresh,
    peerLastReadMessageId: read,
    peerLastReadAt:
      read > fresh.peerLastReadMessageId ? current.peerLastReadAt : fresh.peerLastReadAt,
    peerLastDeliveredMessageId: delivered,
  };
};

const sortConversations = (list) =>
  [...list].sort((a, b) => pinTime(b) - pinTime(a) || activityTime(b) - activityTime(a));

/**
 * A message from a fresh page, keeping the one already held when nothing about it changed: the
 * same object means its row isn't drawn again, so reopening a chat doesn't redraw every bubble.
 */
const fromPage = (held, fresh) => {
  if (!held) return fresh;
  const { localUrl, ...rest } = held;
  return JSON.stringify(rest) === JSON.stringify(fresh) ? held : { ...fresh, localUrl };
};

const isPending = (message) => message.id == null;

/** Server messages in id order, then the ones still being sent in the order they were written. */
const orderMessages = (messages) => [
  ...messages.filter((m) => !isPending(m)).sort((a, b) => a.id - b.id),
  ...messages.filter(isPending),
];

/**
 * Puts a message from the server into a list, replacing the copy this device made while sending
 * it. What the device knows locally (the photo it picked) is kept, so the picture doesn't reload.
 */
const mergeMessage = (messages, message) => {
  const index = messages.findIndex(
    (m) => m.clientId === message.clientId || (m.id != null && m.id === message.id)
  );
  if (index === -1) return orderMessages([...messages, message]);
  const next = [...messages];
  next[index] = { ...message, localUrl: messages[index].localUrl };
  return orderMessages(next);
};

const unreadIn = (messages, meId, lastReadId) =>
  messages.filter((m) => !isPending(m) && m.senderId !== meId && m.id > lastReadId).length;

const patchConversation = (state, conversationId, patch) => {
  const index = state.conversations.findIndex((c) => c.id === conversationId);
  if (index === -1) return null;
  const current = state.conversations[index];
  const next = [...state.conversations];
  next[index] = { ...current, ...(typeof patch === 'function' ? patch(current) : patch) };
  return next;
};

/** Drops what you deleted of a conversation from its thread; messages being sent stay. */
const withoutCleared = (threads, conversationId, upTo) => {
  const thread = threads[conversationId];
  if (!thread || !upTo || !thread.messages.some((m) => m.id != null && m.id <= upTo)) {
    return threads;
  }
  return {
    ...threads,
    [conversationId]: {
      ...thread,
      messages: thread.messages.filter((m) => m.id == null || m.id > upTo),
    },
  };
};

/** Changes a conversation's pins, if they're loaded; the same object when nothing changed. */
const patchPins = (pins, conversationId, change) => {
  const list = pins[conversationId];
  if (!list?.length) return pins;
  const next = change(list);
  const same = next.length === list.length && next.every((m, i) => m === list[i]);
  return same ? pins : { ...pins, [conversationId]: next };
};

const patchThread = (state, conversationId, patch) => {
  const current = state.threads[conversationId];
  if (!current) return state.threads;
  return {
    ...state.threads,
    [conversationId]: { ...current, ...(typeof patch === 'function' ? patch(current) : patch) },
  };
};

const initialState = {
  meId: null,
  conversations: [],
  conversationsLoaded: false,
  /** The conversation on screen, if any. */
  activeId: null,
  /** conversationId → { messages, hasMore, status, loadingOlder } */
  threads: {},
  /** userId → online */
  presence: {},
  /** conversationId → the other person is typing */
  typing: {},
  /** clientId → how much of a file being sent has been uploaded, 0 to 1 */
  uploads: {},
  /** messageId → true: messages you starred. Only yours, on all your devices. */
  starred: {},
  /** conversationId → its pinned messages, the latest pinned first. Shared by both people. */
  pins: {},
  /**
   * A message to go to once its conversation is on screen: from Starred or a search. The
   * conversation takes it when it has loaded.
   */
  jump: null,
};

export const useChatStore = create((set, get) => ({
  ...initialState,

  reset: () => set(initialState),
  setMe: (meId) => set({ meId }),
  setActive: (activeId) => set({ activeId }),

  setConversations: (list, before) =>
    set((state) => {
      // A conversation that was only just opened has no messages, so the server leaves it out.
      const opened = state.conversations.filter(
        (c) => !c.lastMessage && !list.some((fresh) => fresh.id === c.id)
      );
      // A live event (including a block) can arrive while the list is loading.
      const presence = { ...state.presence };
      for (const { peer } of list) {
        if (!before || before[peer.userid] === presence[peer.userid]) {
          presence[peer.userid] = presenceOfPeer(peer);
        }
      }
      // Unchanged conversations keep their object, so a refresh (every reconnect) redraws only
      // the rows that changed.
      const held = new Map(state.conversations.map((c) => [c.id, c]));
      const fresh = list.map((c) => {
        const before = held.get(c.id);
        const merged = mergePeerReceipt(c, before);
        return before && JSON.stringify(before) === JSON.stringify(merged) ? before : merged;
      });
      // Deleted on another device while this one wasn't listening.
      let threads = state.threads;
      for (const c of list) threads = withoutCleared(threads, c.id, c.clearedMessageId);
      return {
        conversations: sortConversations([...fresh, ...opened]),
        conversationsLoaded: true,
        presence,
        threads,
      };
    }),

  upsertConversation: (conversation, before) =>
    set((state) => ({
      conversations: sortConversations([
        mergePeerReceipt(
          conversation,
          state.conversations.find((c) => c.id === conversation.id)
        ),
        ...state.conversations.filter((c) => c.id !== conversation.id),
      ]),
      presence:
        !before || before[conversation.peer.userid] === state.presence[conversation.peer.userid]
          ? { ...state.presence, [conversation.peer.userid]: presenceOfPeer(conversation.peer) }
          : state.presence,
    })),

  setThreadStatus: (conversationId, patch) =>
    set((state) => ({
      threads: {
        ...state.threads,
        [conversationId]: { ...EMPTY_THREAD, ...state.threads[conversationId], ...patch },
      },
    })),

  /**
   * The latest page from the server. If it overlaps what is loaded, older messages stay and the
   * page replaces the rest, which also drops anything deleted meanwhile. If it doesn't (a long
   * time away), the page replaces everything rather than leave a hole in the middle.
   */
  setLatestPage: (conversationId, page) =>
    set((state) => {
      const thread = state.threads[conversationId] ?? EMPTY_THREAD;
      const loaded = thread.messages.filter((m) => !isPending(m));
      const stillSending = thread.messages.filter(
        (m) => isPending(m) && !page.messages.some((fresh) => fresh.clientId === m.clientId)
      );
      const firstId = page.messages[0]?.id ?? Infinity;
      const overlaps = loaded.length > 0 && page.hasMore && loaded.some((m) => m.id >= firstId);
      const older = overlaps ? loaded.filter((m) => m.id < firstId) : [];
      const known = new Map(thread.messages.map((m) => [m.clientId, m]));

      return {
        threads: {
          ...state.threads,
          [conversationId]: {
            ...thread,
            status: 'ready',
            hasMore: overlaps ? thread.hasMore : page.hasMore,
            messages: [
              ...older,
              ...page.messages.map((m) => fromPage(known.get(m.clientId), m)),
              ...stillSending,
            ],
          },
        },
      };
    }),

  addOlderPage: (conversationId, page) =>
    set((state) => ({
      threads: patchThread(state, conversationId, (thread) => {
        const known = new Set(thread.messages.map((m) => m.id));
        return {
          loadingOlder: false,
          hasMore: page.hasMore,
          messages: [...page.messages.filter((m) => !known.has(m.id)), ...thread.messages],
        };
      }),
    })),

  addPending: (message) =>
    set((state) => ({
      threads: patchThread(state, message.conversationId, (thread) => ({
        messages: [...thread.messages, message],
      })),
      // The conversation moves to the top straight away, showing what was just written.
      conversations: sortConversations(
        patchConversation(state, message.conversationId, {
          lastMessage: message,
          lastMessageAt: message.createdAt,
        }) ?? state.conversations
      ),
    })),

  setPendingStatus: (conversationId, clientId, status, error = null) =>
    set((state) => ({
      threads: patchThread(state, conversationId, (thread) => ({
        messages: thread.messages.map((m) =>
          m.clientId === clientId && isPending(m) ? { ...m, status, error } : m
        ),
      })),
    })),

  /** What was measured about a file after its message went on screen. */
  patchPendingAttachment: (conversationId, clientId, patch) =>
    set((state) => ({
      threads: patchThread(state, conversationId, (thread) => ({
        messages: thread.messages.map((m) =>
          m.clientId === clientId && isPending(m) && m.attachment
            ? { ...m, attachment: { ...m.attachment, ...patch } }
            : m
        ),
      })),
    })),

  removePending: (conversationId, clientId) =>
    set((state) => ({
      threads: patchThread(state, conversationId, (thread) => ({
        messages: thread.messages.filter((m) => !(m.clientId === clientId && isPending(m))),
      })),
    })),

  /**
   * A message from the server: one this device sent, one from the user's other device, or one
   * from the other person. Returns false when its conversation isn't known yet, so the caller can
   * fetch the list.
   */
  receiveMessage: (message) => {
    const state = get();
    const conversation = state.conversations.find((c) => c.id === message.conversationId);
    const mine = message.senderId === state.meId;

    set({
      threads: patchThread(state, message.conversationId, (thread) => ({
        messages: mergeMessage(thread.messages, message),
      })),
      typing: mine ? state.typing : { ...state.typing, [message.conversationId]: false },
    });
    if (!conversation) return false;

    const lastId = conversation.lastMessage?.id ?? 0;
    const isNew = message.id > lastId;
    const showsPending = conversation.lastMessage?.clientId === message.clientId;

    set((current) => ({
      conversations: sortConversations(
        patchConversation(current, conversation.id, (c) => ({
          lastMessage: isNew || showsPending ? message : c.lastMessage,
          lastMessageAt: isNew ? message.createdAt : c.lastMessageAt,
          // Read and delivered positions come only from receipts: a reply sent from a
          // notification doesn't mean the messages before it were read.
          unreadCount: !mine && isNew ? c.unreadCount + 1 : c.unreadCount,
          // The server brings it out of Archived for the same message (chat-list.service).
          archived: !mine && isNew && !c.muted ? false : c.archived,
        })) ?? current.conversations
      ),
    }));
    return true;
  },

  /** An edit, or a change to a message's reactions. */
  updateMessage: (message) =>
    set((state) => ({
      threads: patchThread(state, message.conversationId, (thread) => ({
        messages: thread.messages.map((m) =>
          m.id === message.id ? { ...message, localUrl: m.localUrl } : m
        ),
      })),
      pins: patchPins(state.pins, message.conversationId, (list) =>
        list.map((m) =>
          m.id === message.id ? { ...message, pinnedAt: m.pinnedAt, pinnedBy: m.pinnedBy } : m
        )
      ),
      conversations:
        patchConversation(state, message.conversationId, (c) =>
          c.lastMessage?.id === message.id ? { lastMessage: message } : {}
        ) ?? state.conversations,
    })),

  removeMessage: ({ conversationId, messageId, lastMessage }) =>
    set((state) => {
      const thread = state.threads[conversationId];
      const removed = thread?.messages.find((m) => m.id === messageId);
      return {
        pins: patchPins(state.pins, conversationId, (list) =>
          list.filter((m) => m.id !== messageId)
        ),
        threads: patchThread(state, conversationId, (t) => ({
          messages: t.messages
            .filter((m) => m.id !== messageId)
            .map((m) =>
              m.replyTo?.id === messageId
                ? { ...m, replyTo: { ...m.replyTo, deleted: true, body: null } }
                : m
            ),
        })),
        conversations:
          patchConversation(state, conversationId, (c) => {
            const sender = removed?.senderId ?? c.lastMessage?.senderId;
            const wasUnread =
              (removed || c.lastMessage?.id === messageId) &&
              sender !== state.meId &&
              messageId > c.myLastReadMessageId;
            return {
              lastMessage: lastMessage ?? null,
              unreadCount: wasUnread ? Math.max(0, c.unreadCount - 1) : c.unreadCount,
            };
          }) ?? state.conversations,
      };
    }),

  /** Someone's read or delivered position moved: the other person's, or ours on another device. */
  applyReceipt: (receipt) =>
    set((state) => ({
      conversations:
        patchConversation(state, receipt.conversationId, (c) => {
          if (receipt.userId !== state.meId) {
            return {
              peerLastReadMessageId: Math.max(c.peerLastReadMessageId, receipt.lastReadMessageId),
              peerLastReadAt:
                receipt.lastReadMessageId >= c.peerLastReadMessageId
                  ? (receipt.lastReadAt ?? c.peerLastReadAt)
                  : c.peerLastReadAt,
              peerLastDeliveredMessageId: Math.max(
                c.peerLastDeliveredMessageId,
                receipt.lastDeliveredMessageId
              ),
            };
          }

          const lastRead = Math.max(c.myLastReadMessageId, receipt.lastReadMessageId);
          const thread = state.threads[c.id];
          const caughtUp = !c.lastMessage?.id || lastRead >= c.lastMessage.id;
          return {
            myLastReadMessageId: lastRead,
            unreadCount: caughtUp
              ? 0
              : thread?.status === 'ready'
                ? Math.min(c.unreadCount, unreadIn(thread.messages, state.meId, lastRead))
                : c.unreadCount,
          };
        }) ?? state.conversations,
    })),

  setUploadProgress: (clientId, progress) =>
    set((state) => {
      const uploads = { ...state.uploads };
      if (progress == null) delete uploads[clientId];
      else uploads[clientId] = progress;
      return { uploads };
    }),

  /** New links for a file, wherever it shows in the conversation. */
  replaceAttachment: (conversationId, attachment) =>
    set((state) => {
      const swap = (m) =>
        m?.attachment?.id === attachment.id ? { ...m, attachment: { ...attachment } } : m;
      return {
        threads: patchThread(state, conversationId, (thread) => ({
          messages: thread.messages.map(swap),
        })),
        conversations:
          patchConversation(state, conversationId, (c) => ({ lastMessage: swap(c.lastMessage) })) ??
          state.conversations,
      };
    }),

  setPins: (conversationId, messages) =>
    set((state) => ({ pins: { ...state.pins, [conversationId]: messages } })),
  setStarredIds: (messageIds) =>
    set({ starred: Object.fromEntries(messageIds.map((id) => [id, true])) }),
  setStarred: (messageId, starred) =>
    set((state) => {
      const next = { ...state.starred };
      if (starred) next[messageId] = true;
      else delete next[messageId];
      return { starred: next };
    }),
  requestJump: (conversationId, messageId) => set({ jump: { conversationId, messageId } }),
  clearJump: () => set({ jump: null }),

  /** Muted, blocked, pinned, archived or marked unread, here or on another of your devices. */
  setConversationSettings: (conversationId, settings) =>
    set((state) => {
      const patch = {};
      for (const key of ['muted', 'blocked', 'archived', 'markedUnread']) {
        if (typeof settings[key] === 'boolean') patch[key] = settings[key];
      }
      if (settings.pinnedAt !== undefined) patch.pinnedAt = settings.pinnedAt;
      const cleared = settings.clearedMessageId;
      const next = patchConversation(
        state,
        conversationId,
        cleared
          ? (c) => ({
              ...patch,
              clearedMessageId: cleared,
              lastMessage:
                c.lastMessage?.id != null && c.lastMessage.id <= cleared ? null : c.lastMessage,
              unreadCount:
                c.lastMessage?.id != null && c.lastMessage.id > cleared ? c.unreadCount : 0,
            })
          : patch
      );
      if (!next) return {};
      return {
        conversations: 'pinnedAt' in patch ? sortConversations(next) : next,
        threads: withoutCleared(state.threads, conversationId, cleared),
        pins: cleared
          ? patchPins(state.pins, conversationId, (list) => list.filter((m) => m.id > cleared))
          : state.pins,
      };
    }),

  setTyping: (conversationId, typing) =>
    set((state) => ({ typing: { ...state.typing, [conversationId]: typing } })),

  setPresence: (userId, online, lastSeenAt) =>
    set((state) => ({
      presence: { ...state.presence, [userId]: { online, lastSeenAt: lastSeenAt ?? null } },
    })),
}));

// ── What screens read ───────────────────────────────────────────────────────

export const selectThread = (conversationId) => (state) =>
  state.threads[conversationId] ?? EMPTY_THREAD;

const NO_PINS = [];

export const selectPins = (conversationId) => (state) => state.pins[conversationId] ?? NO_PINS;

export const selectConversation = (conversationId) => (state) =>
  state.conversations.find((c) => c.id === conversationId) ?? null;

/**
 * Whether a conversation belongs in your list. One you deleted stays out until its next
 * message, as on the server; one you've only just opened shows.
 */
export const isListed = (conversation) =>
  !(conversation.clearedMessageId && !conversation.lastMessage);

/** A chat marked unread counts as one, like a message waiting. */
export const unreadOf = (conversation) =>
  conversation.unreadCount || (conversation.markedUnread ? 1 : 0);

/** For the Messages badge. Archived chats wait in Archived, so they don't add to it. */
export const selectUnreadTotal = (state) =>
  state.conversations.reduce((sum, c) => sum + (c.archived ? 0 : unreadOf(c)), 0);

/** 'sending' | 'failed' | 'sent' | 'delivered' | 'read' for a message the user wrote. */
export const messageStatus = (message, conversation) => {
  if (message.id == null) return message.status;
  if (!conversation) return 'sent';
  if (message.id <= conversation.peerLastReadMessageId) return 'read';
  if (message.id <= conversation.peerLastDeliveredMessageId) return 'delivered';
  return 'sent';
};

/** One line for a conversation list or a notification. */
export const previewOf = (message, meId) => {
  if (!message) return '';
  if (message.type === 'call') {
    const outcome = message.call?.outcome;
    if (outcome === 'missed') return message.senderId === meId ? 'No answer' : 'Missed call';
    if (outcome === 'rejected') return 'Declined call';
    return 'Video call';
  }
  const text = message.sound
    ? '🔊 ' + message.sound.name
    : message.type === 'room' && message.room
      ? `🎧 Listen together: ${message.room.name}`
      : message.body || (message.type === 'gif' ? 'GIF' : attachmentLabel(message.attachment));
  return message.senderId === meId ? `You: ${text}` : text;
};
