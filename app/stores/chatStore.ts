import { create } from 'zustand';
import { attachmentLabel, type AttachmentKind } from '@/lib/attachments';
import type { Song } from '@/types/song';

/**
 * Everything the app knows about direct messages. Only this file changes that state; lib/chat
 * talks to the server and calls these actions. The web has the same store in
 * client/src/stores/chatStore.js: change them together.
 *
 * A message waiting to be sent sits in its thread like any other, with `id: null` and a
 * `status` of 'sending' or 'failed'. Its `clientId` stays the same once the server has it, so
 * that is what lists use as a key.
 */

/**
 * A 'gif' carries its picture as an image attachment on Klipy's file host. A 'song' carries the
 * catalog's copy of the song, and its name and artists as text for older app versions.
 */
export type MessageType = 'text' | 'image' | 'file' | 'call' | 'gif' | 'song' | 'room';

/**
 * A file in a message. Files sent since they moved to private storage have an `id`, a name and
 * signed links that last at least six hours (`expiresAt`); photos from before are a public `url`
 * only. On a message being sent, `url` is the file on this device.
 */
export interface Attachment {
  id?: string;
  kind?: AttachmentKind;
  name?: string;
  mime?: string;
  size?: number;
  width?: number;
  height?: number;
  durationSec?: number;
  preview?: string;
  mp4?: string;
  url: string | null;
  downloadUrl?: string | null;
  expiresAt?: string | null;
}

export interface ReplyPreview {
  id: number;
  senderId: number;
  type: MessageType;
  body: string | null;
  hasAttachment: boolean;
  attachmentKind?: AttachmentKind | null;
  attachmentName?: string | null;
  deleted: boolean;
}

export interface Reaction {
  emoji: string;
  userIds: number[];
}

export interface ChatMessage {
  /** Null until the server has stored it. */
  id: number | null;
  conversationId: number;
  senderId: number;
  clientId: string;
  type: MessageType;
  body: string | null;
  attachment: Attachment | null;
  call: { outcome: 'missed' | 'completed' | 'rejected'; durationSec?: number } | null;
  /** Missing on messages from servers before shared songs. */
  song?: Song | null;
  /** An invite to listen together: the room as the server last saw it. */
  room?: { id: string; name: string; live: boolean; members: number } | null;
  /** Forwarded from another conversation. */
  forwarded?: boolean;
  /** The first link in a text message, as the server read the page. No image, on purpose. */
  link?: { url: string; title: string | null; description: string | null; siteName: string } | null;
  replyTo: ReplyPreview | null;
  reactions: Reaction[];
  sound?: { name: string; url: string };
  editedAt: string | null;
  createdAt: string;
  /** Only on a message this device is sending. */
  status?: 'sending' | 'failed';
  error?: string | null;
  /** The photo as picked on this device, shown instead of downloading it again. */
  localUrl?: string;
  /** Only on a message in a conversation's pins: when it was pinned, and by whom. */
  pinnedAt?: string;
  pinnedBy?: number | null;
}

export interface Peer {
  userid: number;
  name: string;
  username: string;
  profilepic: string | null;
  online: boolean;
  lastSeenAt?: string | null;
}

export interface Conversation {
  id: number;
  peer: Peer;
  lastMessage: ChatMessage | null;
  lastMessageAt: string | null;
  createdAt: string;
  unreadCount: number;
  myLastReadMessageId: number;
  peerLastReadMessageId: number;
  peerLastReadAt: string | null;
  peerLastDeliveredMessageId: number;
  /** You muted it: nothing is shown for its messages. Missing from servers before muting. */
  muted?: boolean;
  /** You blocked the other person. */
  blocked?: boolean;
  /** Pinned to the top of your list, the latest pinned first. Missing from older servers. */
  pinnedAt?: string | null;
  /** In Archived. A message from the other person brings it back, unless it's muted. */
  archived?: boolean;
  /** Marked unread to come back to: a dot until it's opened. */
  markedUnread?: boolean;
  /** You deleted the chat up to this message: nothing up to it is shown. */
  clearedMessageId?: number;
}

/** What can change about a conversation from your other devices (chat:settings). */
export interface ConversationSettings {
  muted?: boolean;
  blocked?: boolean;
  pinnedAt?: string | null;
  archived?: boolean;
  markedUnread?: boolean;
  clearedMessageId?: number;
}

export interface Receipt {
  conversationId: number;
  userId: number;
  lastReadMessageId: number;
  lastReadAt: string | null;
  lastDeliveredMessageId: number;
}

export interface Thread {
  messages: ChatMessage[];
  hasMore: boolean;
  status: 'idle' | 'loading' | 'ready' | 'error';
  loadingOlder: boolean;
}

export interface MessagePage {
  messages: ChatMessage[];
  hasMore: boolean;
}

export type MessageStatus = 'sending' | 'failed' | 'sent' | 'delivered' | 'read';

type Presence = Record<number, { online: boolean; lastSeenAt: string | null }>;

interface ChatData {
  meId: number | null;
  conversations: Conversation[];
  conversationsLoaded: boolean;
  /** The conversation on screen, if any. */
  activeId: number | null;
  threads: Record<number, Thread>;
  /** userId → live presence, kept off disk */
  presence: Presence;
  /** conversationId → the other person is typing */
  typing: Record<number, boolean>;
  /** clientId → how much of a file being sent has been uploaded, 0 to 1 */
  uploads: Record<string, number>;
  /** Messages you starred, by id. Only yours, on all your devices. */
  starred: Record<number, true>;
  /** conversationId → its pinned messages, the latest pinned first. Shared by both people. */
  pins: Record<number, ChatMessage[]>;
  /**
   * A message to go to once its conversation is on screen: from Starred or a search. The screen
   * takes it when the conversation has loaded.
   */
  jump: { conversationId: number; messageId: number } | null;
}

interface ChatActions {
  reset: () => void;
  setMe: (meId: number | null) => void;
  setActive: (activeId: number | null) => void;
  setConversations: (list: Conversation[], before?: Presence) => void;
  /**
   * What the phone kept from last time (lib/chatCache). Only fills what the server hasn't
   * answered yet: its list and messages always win.
   */
  hydrate: (
    conversations: Conversation[],
    threads: Record<number, { messages: ChatMessage[]; hasMore: boolean }>
  ) => void;
  upsertConversation: (conversation: Conversation, before?: Presence) => void;
  setThreadStatus: (conversationId: number, patch: Partial<Thread>) => void;
  setLatestPage: (conversationId: number, page: MessagePage) => void;
  addOlderPage: (conversationId: number, page: MessagePage) => void;
  addPending: (message: ChatMessage) => void;
  setPendingStatus: (
    conversationId: number,
    clientId: string,
    status: 'sending' | 'failed',
    error?: string | null
  ) => void;
  removePending: (conversationId: number, clientId: string) => void;
  patchPendingAttachment: (
    conversationId: number,
    clientId: string,
    patch: Partial<Attachment>
  ) => void;
  setUploadProgress: (clientId: string, progress: number | null) => void;
  replaceAttachment: (conversationId: number, attachment: Attachment) => void;
  receiveMessage: (message: ChatMessage) => boolean;
  updateMessage: (message: ChatMessage) => void;
  removeMessage: (event: {
    conversationId: number;
    messageId: number;
    lastMessage?: ChatMessage | null;
  }) => void;
  applyReceipt: (receipt: Receipt) => void;
  setPins: (conversationId: number, messages: ChatMessage[]) => void;
  setStarredIds: (messageIds: number[]) => void;
  setStarred: (messageId: number, starred: boolean) => void;
  requestJump: (conversationId: number, messageId: number) => void;
  clearJump: () => void;
  /** Muted, blocked, pinned, archived or marked unread, here or on another of your devices. */
  setConversationSettings: (conversationId: number, settings: ConversationSettings) => void;
  setTyping: (conversationId: number, typing: boolean) => void;
  setPresence: (userId: number, online: boolean, lastSeenAt?: string | null) => void;
}

export type ChatState = ChatData & ChatActions;

const EMPTY_THREAD: Thread = { messages: [], hasMore: false, status: 'idle', loadingOlder: false };

const activityTime = (conversation: Conversation) =>
  Date.parse(conversation.lastMessageAt || conversation.createdAt) || 0;

const pinTime = (conversation: Conversation) =>
  conversation.pinnedAt ? Date.parse(conversation.pinnedAt) || 1 : 0;

/** Pinned first, the latest pinned on top; then the most recent. The server sorts the same. */
const presenceOfPeer = (peer: Peer) => ({
  online: peer.online,
  lastSeenAt: peer.lastSeenAt ?? null,
});

const mergePeerReceipt = (fresh: Conversation, current?: Conversation): Conversation => {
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

const sortConversations = (list: Conversation[]) =>
  [...list].sort((a, b) => pinTime(b) - pinTime(a) || activityTime(b) - activityTime(a));

/**
 * A message from a fresh page, keeping the one already held when nothing about it changed: the
 * same object means its row isn't drawn again, so reopening a chat doesn't redraw every bubble.
 */
const fromPage = (held: ChatMessage | undefined, fresh: ChatMessage): ChatMessage => {
  if (!held) return fresh;
  const { localUrl, ...rest } = held;
  return JSON.stringify(rest) === JSON.stringify(fresh) ? held : { ...fresh, localUrl };
};

const isPending = (message: ChatMessage) => message.id == null;

/** Server messages in id order, then the ones still being sent in the order they were written. */
const orderMessages = (messages: ChatMessage[]) => [
  ...messages.filter((m) => !isPending(m)).sort((a, b) => a.id! - b.id!),
  ...messages.filter(isPending),
];

/**
 * Puts a message from the server into a list, replacing the copy this device made while sending
 * it. What the device knows locally (the photo it picked) is kept, so the picture doesn't reload.
 */
const mergeMessage = (messages: ChatMessage[], message: ChatMessage) => {
  const index = messages.findIndex(
    (m) => m.clientId === message.clientId || (m.id != null && m.id === message.id)
  );
  if (index === -1) return orderMessages([...messages, message]);
  const next = [...messages];
  next[index] = { ...message, localUrl: messages[index].localUrl };
  return orderMessages(next);
};

const unreadIn = (messages: ChatMessage[], meId: number | null, lastReadId: number) =>
  messages.filter((m) => m.id != null && m.senderId !== meId && m.id > lastReadId).length;

type Patch<T> = Partial<T> | ((current: T) => Partial<T>);

/** Drops what you deleted of a conversation from its thread; messages being sent stay. */
const withoutCleared = (
  threads: Record<number, Thread>,
  conversationId: number,
  upTo: number | undefined
): Record<number, Thread> => {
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

const patchConversation = (
  state: ChatData,
  conversationId: number,
  patch: Patch<Conversation>
): Conversation[] | null => {
  const index = state.conversations.findIndex((c) => c.id === conversationId);
  if (index === -1) return null;
  const current = state.conversations[index];
  const next = [...state.conversations];
  next[index] = { ...current, ...(typeof patch === 'function' ? patch(current) : patch) };
  return next;
};

/** Changes a conversation's pins, if they're loaded; the same object when nothing changed. */
const patchPins = (
  pins: Record<number, ChatMessage[]>,
  conversationId: number,
  change: (list: ChatMessage[]) => ChatMessage[]
): Record<number, ChatMessage[]> => {
  const list = pins[conversationId];
  if (!list?.length) return pins;
  const next = change(list);
  const same = next.length === list.length && next.every((m, i) => m === list[i]);
  return same ? pins : { ...pins, [conversationId]: next };
};

const patchThread = (state: ChatData, conversationId: number, patch: Patch<Thread>) => {
  const current = state.threads[conversationId];
  if (!current) return state.threads;
  return {
    ...state.threads,
    [conversationId]: { ...current, ...(typeof patch === 'function' ? patch(current) : patch) },
  };
};

const initialState: ChatData = {
  meId: null,
  conversations: [],
  conversationsLoaded: false,
  activeId: null,
  threads: {},
  presence: {},
  typing: {},
  uploads: {},
  starred: {},
  pins: {},
  jump: null,
};

export const useChatStore = create<ChatState>((set, get) => ({
  ...initialState,

  reset: () => set(initialState),
  setMe: (meId) => set({ meId }),
  setActive: (activeId) => set({ activeId }),

  hydrate: (conversations, threads) =>
    set((state) => {
      const restored: Record<number, Thread> = {};
      for (const [id, cached] of Object.entries(threads)) {
        restored[Number(id)] = {
          messages: cached.messages,
          hasMore: cached.hasMore,
          status: 'ready',
          loadingOlder: false,
        };
      }
      return {
        conversations: state.conversationsLoaded ? state.conversations : conversations,
        conversationsLoaded: state.conversationsLoaded || conversations.length > 0,
        // A thread already loading or loaded from the server is left as it is.
        threads: { ...restored, ...state.threads },
      };
    }),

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
      const overlaps = loaded.length > 0 && page.hasMore && loaded.some((m) => m.id! >= firstId);
      const older = overlaps ? loaded.filter((m) => m.id! < firstId) : [];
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
      const swap = <T extends ChatMessage | null>(m: T): T =>
        m?.attachment?.id && m.attachment.id === attachment.id
          ? { ...m, attachment: { ...attachment } }
          : m;
      return {
        threads: patchThread(state, conversationId, (thread) => ({
          messages: thread.messages.map(swap),
        })),
        conversations:
          patchConversation(state, conversationId, (c) => ({ lastMessage: swap(c.lastMessage) })) ??
          state.conversations,
      };
    }),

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
    const id = message.id!;

    set({
      threads: patchThread(state, message.conversationId, (thread) => ({
        messages: mergeMessage(thread.messages, message),
      })),
      typing: mine ? state.typing : { ...state.typing, [message.conversationId]: false },
    });
    if (!conversation) return false;

    const lastId = conversation.lastMessage?.id ?? 0;
    const isNew = id > lastId;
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
              Boolean(removed || c.lastMessage?.id === messageId) &&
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

  setPins: (conversationId, messages) =>
    set((state) => ({ pins: { ...state.pins, [conversationId]: messages } })),
  setStarredIds: (messageIds) =>
    set({ starred: Object.fromEntries(messageIds.map((id) => [id, true as const])) }),
  setStarred: (messageId, starred) =>
    set((state) => {
      const next = { ...state.starred };
      if (starred) next[messageId] = true;
      else delete next[messageId];
      return { starred: next };
    }),
  requestJump: (conversationId, messageId) => set({ jump: { conversationId, messageId } }),
  clearJump: () => set({ jump: null }),

  setConversationSettings: (conversationId, settings) =>
    set((state) => {
      const patch: Patch<Conversation> = {};
      for (const key of ['muted', 'blocked', 'archived', 'markedUnread'] as const) {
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
          ? patchPins(state.pins, conversationId, (list) => list.filter((m) => m.id! > cleared))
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

export const selectThread =
  (conversationId: number | null) =>
  (state: ChatState): Thread =>
    (conversationId != null && state.threads[conversationId]) || EMPTY_THREAD;

const NO_PINS: ChatMessage[] = [];

export const selectPins =
  (conversationId: number | null) =>
  (state: ChatState): ChatMessage[] =>
    (conversationId != null && state.pins[conversationId]) || NO_PINS;

export const selectConversation =
  (conversationId: number | null) =>
  (state: ChatState): Conversation | null =>
    state.conversations.find((c) => c.id === conversationId) ?? null;

/**
 * Whether a conversation belongs in your list. One you deleted stays out until its next
 * message, as on the server; one you've only just opened shows.
 */
export const isListed = (conversation: Conversation) =>
  !(conversation.clearedMessageId && !conversation.lastMessage);

/** A chat marked unread counts as one, like a message waiting. */
export const unreadOf = (conversation: Conversation) =>
  conversation.unreadCount || (conversation.markedUnread ? 1 : 0);

/** For the Messages badge. Archived chats wait in Archived, so they don't add to it. */
export const selectUnreadTotal = (state: ChatState) =>
  state.conversations.reduce((sum, c) => sum + (c.archived ? 0 : unreadOf(c)), 0);

/** The state of a message the user wrote, for its tick. */
export const messageStatus = (
  message: ChatMessage,
  conversation: Conversation | null
): MessageStatus => {
  if (message.id == null) return message.status ?? 'sending';
  if (!conversation) return 'sent';
  if (message.id <= conversation.peerLastReadMessageId) return 'read';
  if (message.id <= conversation.peerLastDeliveredMessageId) return 'delivered';
  return 'sent';
};

/** One line for a conversation list or a notification. */
export const previewOf = (message: ChatMessage | null, meId: number | null): string => {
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
