import ImageGallery, { type GalleryPhoto } from '@/components/ImageGallery';
import { GifPickerModal, type MediaSize } from '@/components/music/group/GifPickerModal';
import SwipeableModal from '@/components/SwipeableModal';
import ChatInput, { inputBottomPadding } from '@/components/chat/ChatInput';
import DateBubble from '@/components/chat/DateBubble';
import MessageBubble from '@/components/chat/MessageBubble';
import Avatar from '@/components/chat/Avatar';
import MessageHeader from '@/components/chat/MessageHeader';
import ChatSearchSheet from '@/components/chat/ChatSearchSheet';
import SendToChatSheet from '@/components/chat/SendToChatSheet';
import SongPickerSheet from '@/components/chat/SongPickerSheet';
import OptionItem from '@/components/chat/SheetOption';
import PinnedBar from '@/components/chat/PinnedBar';
import { SettingsRow } from '@/components/profile/SettingsGroup';
import Toggle from '@/components/ui/Toggle';
import VideoViewer from '@/components/chat/VideoViewer';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import {
  deleteMessage,
  discardMessage,
  editMessage,
  forwardMessage,
  freshAttachment,
  loadOlder,
  loadPins,
  loadThread,
  loadUntil,
  markRead,
  retryMessage,
  sendGif,
  setBlocked,
  setMessagePinned,
  setMessageStarred,
  setMuted,
  sendMessage,
  sendSong,
  setTyping,
  toggleReaction,
  type PickedFile,
} from '@/lib/chat';
import { attachmentLabel, MAX_FILES_AT_ONCE } from '@/lib/attachments';
import {
  allowGallery,
  downloadToCache,
  openFile,
  pickDocuments,
  pickMedia,
  saveAttachment,
  type Picked,
} from '@/lib/chatFiles';
import { putConversationOnScreen, registerConversationScreen } from '@/lib/chatScreen';
import { traceMark, traceStart } from '@/lib/perfTrace';
import { BUTTON_PRESS_SCALE, EASE_OUT, SHEET_CLOSE_WAIT_MS as SHEET_CLOSE_MS } from '@/lib/motion';
import {
  messageStatus,
  previewOf,
  selectConversation,
  selectPins,
  selectThread,
  useChatStore,
  type ChatMessage,
} from '@/stores/chatStore';
import { useMediaStore } from '@/stores/mediaStore';
import type { Song } from '@/types/song';
import { getOptimizedImageUrl } from '@/utils/Cloudinary';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  FlatList,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

const QUICK_REACTIONS = ['❤️', '😂', '🔥', '👍', '😮', '😢'];

const formatFullDateTime = (dateString?: string | null) => {
  if (!dateString) return '';
  return new Date(dateString).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/** The local calendar day, as a number: cheap to compare. */
const dayKey = (dateString: string) => {
  const date = new Date(dateString);
  return date.getFullYear() * 10000 + date.getMonth() * 100 + date.getDate();
};

/** Photos the gallery shows: GIFs and stickers play in the chat instead. */
const isGalleryPhoto = (m: ChatMessage) =>
  Boolean(m.attachment?.url) &&
  m.id != null &&
  m.type !== 'gif' &&
  (m.attachment?.kind ?? 'image') === 'image';

const NO_PHOTOS: (GalleryPhoto & { id: number | null })[] = [];

const formatDate = (dateString: string) => {
  const date = new Date(dateString);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== today.getFullYear() ? 'numeric' : undefined,
  });
};

/** A gap this long starts a new run of messages, even from the same person. */
const GROUP_GAP_MS = 5 * 60 * 1000;
/** With this many unread, the chat opens at the first of them instead of at the latest. */
const OPEN_AT_UNREAD_FROM = 6;
const HIGHLIGHT_MS = 1600;

/** Scrolled this far back, a button appears to return to the latest message. */
const JUMP_BUTTON_AFTER = 400;

/** Space under the message box above the keyboard. */
const INPUT_GAP_OVER_KEYBOARD = 8;

const JUMP_ENTER = FadeIn.duration(140).easing(EASE_OUT);
const JUMP_EXIT = FadeOut.duration(100).easing(EASE_OUT);

type Row =
  | { type: 'date'; id: string; date: string }
  | { type: 'unread'; id: string; count: number }
  | { type: 'message'; message: ChatMessage; startsGroup: boolean; endsGroup: boolean };

const ChatWithUser = () => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const inputBottomGap = inputBottomPadding(insets.bottom);

  const activeId = useChatStore((s) => s.activeId);
  const meId = useChatStore((s) => s.meId);
  const conversation = useChatStore(selectConversation(activeId));
  const thread = useChatStore(selectThread(activeId));
  const isOnline = useChatStore((s) =>
    Boolean(conversation && s.presence[conversation.peer.userid])
  );
  const isTyping = useChatStore((s) => Boolean(activeId && s.typing[activeId]));
  const starredIds = useChatStore((s) => s.starred);
  const pins = useChatStore(selectPins(activeId));
  const jump = useChatStore((s) => s.jump);

  const [files, setFiles] = useState<PickedFile[]>([]);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [selected, setSelected] = useState<ChatMessage | null>(null);
  // One sheet whose contents change. Opening a second sheet while the first closes doesn't work:
  // the first one reports "closed" when its animation ends, which shut the one that replaced it.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [gifsOpen, setGifsOpen] = useState(false);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [songsOpen, setSongsOpen] = useState(false);
  const [sheetView, setSheetView] = useState<
    'options' | 'confirm-delete' | 'info' | 'attach' | 'profile' | 'confirm-block'
  >('options');
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const [playing, setPlaying] = useState<ChatMessage | null>(null);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);

  const listRef = useRef<FlatList<Row>>(null);
  const { messages } = thread;

  // Where the unread messages started when the chat was opened. Taken once, before the read
  // receipt moves it, so the line stays put while the chat is open.
  const [unreadAtOpen, setUnreadAtOpen] = useState<{
    conversationId: number;
    firstId: number | null;
    count: number;
  } | null>(null);
  if (
    activeId &&
    conversation &&
    thread.status === 'ready' &&
    unreadAtOpen?.conversationId !== activeId
  ) {
    const readUpTo = conversation.myLastReadMessageId;
    const first = messages.find((m) => m.id != null && m.id > readUpTo && m.senderId !== meId);
    setUnreadAtOpen({
      conversationId: activeId,
      firstId: first?.id ?? null,
      count: first ? Math.max(conversation.unreadCount, 1) : 0,
    });
  }
  const firstUnreadId = unreadAtOpen?.conversationId === activeId ? unreadAtOpen.firstId : null;
  const unreadCountAtOpen = unreadAtOpen?.conversationId === activeId ? unreadAtOpen.count : 0;
  const peerName = conversation?.peer.name ?? '';

  useEffect(() => {
    if (!activeId) return;
    void loadThread(activeId);
    void loadPins(activeId);
  }, [activeId]);

  // Switching to another conversation, or leaving: the other person stops seeing "typing…".
  useEffect(
    () => () => {
      if (activeId) setTyping(activeId, false);
    },
    [activeId]
  );

  // Another screen pushed on top (a profile, a photo) keeps this one mounted: it isn't in front.
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        traceMark('blur');
        setFocused(false);
      };
    }, [])
  );
  useEffect(() => {
    if (!focused || !activeId) return undefined;
    return putConversationOnScreen(activeId);
  }, [focused, activeId]);

  // Read receipts go out only while the conversation is in front with the app in front.
  const lastId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].id != null) return messages[i].id;
    }
    return null;
  }, [messages]);

  // Opened from a notification on a cold start, the messages can arrive before the list does.
  const known = Boolean(conversation);
  useEffect(() => {
    if (!activeId || !known || !focused || thread.status !== 'ready') return;
    if (AppState.currentState === 'active') markRead(activeId);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') markRead(activeId);
    });
    return () => subscription.remove();
  }, [activeId, known, focused, thread.status, lastId]);

  const handleTyping = useCallback(
    (hasText: boolean) => {
      if (activeId) setTyping(activeId, hasText);
    },
    [activeId]
  );

  const handleSend = useCallback(
    (text: string) => {
      if (!activeId || (!text.trim() && files.length === 0)) return;
      sendMessage(activeId, { body: text, files, replyTo });
      setFiles([]);
      setReplyTo(null);
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    },
    [activeId, files, replyTo]
  );

  const handleOpenGifs = useCallback(() => {
    Keyboard.dismiss();
    setGifsOpen(true);
  }, []);

  const handleSendGif = useCallback(
    (url: string, size?: MediaSize) => {
      if (!activeId) return;
      // Clips and stickers have a .gif too; anything else wouldn't be accepted.
      if (!/\.gif$/i.test(url)) {
        toast("This one can't be sent here. Pick another.", { type: 'error' });
        return;
      }
      sendGif(activeId, { url, ...size }, replyTo);
      setReplyTo(null);
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    },
    [activeId, replyTo]
  );

  const handleSendVoice = useCallback(
    (file: PickedFile) => {
      if (!activeId) return;
      sendMessage(activeId, { files: [file], replyTo });
      setReplyTo(null);
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    },
    [activeId, replyTo]
  );

  const handlePickSong = useCallback(() => {
    setSheetOpen(false);
    // The song sheet opens once the attach sheet has gone, so the two don't fight.
    setTimeout(() => setSongsOpen(true), SHEET_CLOSE_MS);
  }, []);

  const handleSendSong = useCallback(
    (song: Song) => {
      setSongsOpen(false);
      if (!activeId) return;
      void sendSong(activeId, song, replyTo);
      setReplyTo(null);
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    },
    [activeId, replyTo]
  );

  const handleAttachment = useCallback(() => {
    Keyboard.dismiss();
    setSheetView('attach');
    setSheetOpen(true);
  }, []);

  const addPicked = useCallback((picked: Picked | null) => {
    if (!picked) return;
    picked.problems.forEach((problem) => toast(problem, { type: 'error' }));
    if (picked.files.length) {
      setFiles((current) => [...current, ...picked.files].slice(0, MAX_FILES_AT_ONCE));
    }
  }, []);

  // The picker opens once the sheet has gone, so the two don't fight over the screen.
  const pickAfterSheet = useCallback(
    (pick: (room: number) => Promise<Picked | null>) => {
      setSheetOpen(false);
      const room = MAX_FILES_AT_ONCE - files.length;
      if (room <= 0) {
        toast(`You can send up to ${MAX_FILES_AT_ONCE} files at once`, { type: 'error' });
        return;
      }
      setTimeout(() => {
        pick(room)
          .then(addPicked)
          .catch((error) => {
            console.error('Picking files failed:', error);
            toast("Couldn't open your files. Try again.", { type: 'error' });
          });
      }, SHEET_CLOSE_MS);
    },
    [files.length, addPicked]
  );

  const handlePickMedia = useCallback(() => pickAfterSheet(pickMedia), [pickAfterSheet]);
  const handlePickDocuments = useCallback(() => pickAfterSheet(pickDocuments), [pickAfterSheet]);
  const handleRemoveFile = useCallback(
    (key: string) => setFiles((current) => current.filter((file) => file.key !== key)),
    []
  );

  // Newest first, for the inverted list. Items keep the same message objects between renders, so
  // only rows whose message changed draw again. Dates are compared as numbers; only the date rows
  // are formatted, because the phone's date formatting is slow enough to notice in a long chat.
  const rows = useMemo(() => {
    const days = messages.map((m) => dayKey(m.createdAt));
    const times = messages.map((m) => Date.parse(m.createdAt));
    const sameRun = (a: number, b: number) => {
      const first = messages[a];
      const second = messages[b];
      return Boolean(
        first &&
        second &&
        first.type !== 'call' &&
        second.type !== 'call' &&
        first.senderId === second.senderId &&
        days[a] === days[b] &&
        Math.abs(times[a] - times[b]) < GROUP_GAP_MS
      );
    };

    const result: Row[] = [];
    messages.forEach((message, i) => {
      if (i === 0 || days[i - 1] !== days[i]) {
        result.push({
          type: 'date',
          id: `date-${message.clientId}`,
          date: formatDate(message.createdAt),
        });
      }
      if (firstUnreadId != null && message.id === firstUnreadId) {
        result.push({ type: 'unread', id: 'unread', count: unreadCountAtOpen });
      }
      result.push({
        type: 'message',
        message,
        startsGroup: !sameRun(i - 1, i),
        endsGroup: !sameRun(i, i + 1),
      });
    });
    return result.reverse();
  }, [messages, firstUnreadId, unreadCountAtOpen]);

  // Going to a message: older pages load until it's there, then the list scrolls to it.
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const scrollTarget = useRef<{ index: number; viewPosition: number } | null>(null);
  const scrollToRow = useCallback((index: number, viewPosition: number, animated = true) => {
    scrollTarget.current = { index, viewPosition };
    listRef.current?.scrollToIndex({ index, viewPosition, animated });
  }, []);
  // Rows further than what's drawn have no measured place yet: get near, then try again.
  const handleScrollToIndexFailed = useCallback(
    ({ index, averageItemLength }: { index: number; averageItemLength: number }) => {
      listRef.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
      setTimeout(() => {
        const target = scrollTarget.current;
        if (target?.index === index) {
          listRef.current?.scrollToIndex({ ...target, animated: true });
        }
      }, 120);
    },
    []
  );

  // What the list shows, for code that runs after it is drawn.
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  const jumpTo = useCallback(
    async (messageId: number) => {
      if (!activeId) return;
      if (!(await loadUntil(activeId, messageId))) {
        toast("That message isn't in this chat anymore");
        return;
      }
      // The rows for what just loaded are drawn on the next frame.
      requestAnimationFrame(() => {
        const index = rowsRef.current.findIndex(
          (row) => row.type === 'message' && row.message.id === messageId
        );
        if (index === -1) return;
        scrollToRow(index, 0.5);
        setHighlightId(messageId);
      });
    },
    [activeId, scrollToRow]
  );
  useEffect(() => {
    if (highlightId == null) return undefined;
    const timer = setTimeout(() => setHighlightId(null), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlightId]);

  // Sent here from Starred or a search: go to that message once the chat has loaded.
  useEffect(() => {
    if (!jump || jump.conversationId !== activeId || thread.status !== 'ready') return;
    useChatStore.getState().clearJump();
    void jumpTo(jump.messageId);
  }, [jump, activeId, thread.status, jumpTo]);

  // Opening with a lot unread starts at the first of them, the line at the top of the screen.
  const openedAtUnread = useRef<number | null>(null);
  useEffect(() => {
    if (!activeId || firstUnreadId == null || openedAtUnread.current === activeId) return;
    openedAtUnread.current = activeId;
    if (unreadCountAtOpen < OPEN_AT_UNREAD_FROM) return;
    const index = rowsRef.current.findIndex((row) => row.type === 'unread');
    if (index === -1) return;
    // The list upside down: a row's far end is the top of the screen.
    const timer = setTimeout(() => scrollToRow(index, 1, false), 60);
    return () => clearTimeout(timer);
  }, [activeId, firstUnreadId, unreadCountAtOpen, scrollToRow]);

  // Built when the gallery opens, not on every message: each photo's date is slow to format.
  const galleryOpen = galleryIndex != null;
  const photos = useMemo(
    () =>
      galleryOpen
        ? messages.filter(isGalleryPhoto).map((m): GalleryPhoto & { id: number | null } => ({
            id: m.id,
            url: m.attachment!.url!,
            name: m.attachment!.name,
            // The size the bubble already downloaded, shown until the full photo arrives.
            preview:
              m.localUrl ||
              (m.attachment!.id
                ? m.attachment!.url!
                : getOptimizedImageUrl(m.attachment!.url!, { thumbnail: true })),
            title: m.senderId === meId ? 'You' : peerName,
            subtitle: formatFullDateTime(m.createdAt),
            caption: m.body,
          }))
        : NO_PHOTOS,
    [galleryOpen, messages, meId, peerName]
  );

  // Read through a ref so the handler, and with it every bubble, doesn't change with each message.
  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const handleOpenMedia = useCallback((message: ChatMessage) => {
    if (message.attachment?.kind === 'video') {
      // Its links may have run out (a chat kept on the phone): renewed before it plays.
      freshAttachment(message)
        .then((attachment) => attachment?.url && setPlaying({ ...message, attachment }))
        .catch(() => toast("Couldn't open the video. Try again.", { type: 'error' }));
      return;
    }
    const index = messagesRef.current
      .filter(isGalleryPhoto)
      .findIndex((item) => item.id === message.id);
    if (index !== -1) setGalleryIndex(index);
  }, []);

  const handleLongPress = useCallback((message: ChatMessage) => {
    Keyboard.dismiss();
    setSelected(message);
    setSheetView('options');
    setSheetOpen(true);
  }, []);

  const closeSheet = useCallback(() => setSheetOpen(false), []);

  // Reactions, edits and deletes show at once and are put back if the server says no.
  const handleReact = useCallback((message: ChatMessage, emoji: string) => {
    const { meId: me, updateMessage } = useChatStore.getState();
    if (message.id == null || me == null) return;
    const had = message.reactions.find((r) => r.userIds.includes(me))?.emoji;
    const without = message.reactions
      .map((r) => ({ ...r, userIds: r.userIds.filter((id) => id !== me) }))
      .filter((r) => r.userIds.length > 0);
    const reactions =
      had === emoji
        ? without
        : without.some((r) => r.emoji === emoji)
          ? without.map((r) => (r.emoji === emoji ? { ...r, userIds: [...r.userIds, me] } : r))
          : [...without, { emoji, userIds: [me] }];
    updateMessage({ ...message, reactions });

    toggleReaction(message, emoji).catch(() => {
      updateMessage(message);
      toast("Couldn't add your reaction. Try again.", { type: 'error' });
    });
  }, []);

  const handleReply = useCallback(() => {
    setSheetOpen(false);
    setEditing(null);
    setReplyTo(selected);
  }, [selected]);

  const handleSwipeReply = useCallback((message: ChatMessage) => {
    if (message.id == null || message.type === 'call') return;
    setEditing(null);
    setReplyTo(message);
  }, []);

  const handleForward = useCallback(() => {
    const target = selected;
    setSheetOpen(false);
    // The list of chats opens once the options sheet has gone.
    setTimeout(() => setForwarding(target), SHEET_CLOSE_MS);
  }, [selected]);

  const handleForwardTo = useCallback(
    (to: { id: number; peer: { name: string } }) => {
      const target = forwarding;
      setForwarding(null);
      if (!target) return;
      const name = to.peer.name.split(' ')[0] || to.peer.name;
      forwardMessage(target, to.id)
        .then(() => toast(`Forwarded to ${name}`, { type: 'success' }))
        .catch((error: Error) =>
          toast(error.message || "Couldn't forward it. Try again.", { type: 'error' })
        );
    },
    [forwarding]
  );

  const handleToggleStar = useCallback(() => {
    const target = selected;
    setSheetOpen(false);
    if (!target || target.id == null) return;
    const starred = !useChatStore.getState().starred[target.id];
    setMessageStarred(target, starred).catch((error: Error) =>
      toast(error.message || "Couldn't change that. Try again.", { type: 'error' })
    );
  }, [selected]);

  const handleTogglePin = useCallback(() => {
    const target = selected;
    setSheetOpen(false);
    if (!target || target.id == null) return;
    const pinned = !useChatStore
      .getState()
      .pins[target.conversationId]?.some((m) => m.id === target.id);
    setMessagePinned(target, pinned)
      .then(() => {
        if (pinned) toast('Pinned for both of you');
      })
      .catch((error: Error) =>
        toast(error.message || "Couldn't change that. Try again.", { type: 'error' })
      );
  }, [selected]);

  const handleStartEdit = useCallback(() => {
    if (!selected) return;
    setSheetOpen(false);
    setReplyTo(null);
    setEditing(selected);
  }, [selected]);

  const handleSaveEdit = useCallback(
    (text: string) => {
      const target = editing;
      const body = text.trim();
      setEditing(null);
      if (!target || body === (target.body || '')) return;

      const { updateMessage } = useChatStore.getState();
      updateMessage({ ...target, body: body || null, editedAt: new Date().toISOString() });
      editMessage(target, body).catch(() => {
        updateMessage(target);
        toast("Couldn't save your edit. Try again.", { type: 'error' });
      });
    },
    [editing]
  );

  const handleDelete = useCallback(() => {
    const target = selected;
    if (!target) return;
    // Never reached the server, so there's nothing to delete there.
    if (target.id == null) {
      setSheetOpen(false);
      discardMessage(target);
      return;
    }
    setSheetView('confirm-delete');
  }, [selected]);

  const handleConfirmDelete = useCallback(() => {
    const target = selected;
    setSheetOpen(false);
    if (!target || target.id == null) return;

    const state = useChatStore.getState();
    const current = state.conversations.find((c) => c.id === target.conversationId);
    const remaining = (state.threads[target.conversationId]?.messages ?? []).filter(
      (m) => m.id !== target.id
    );
    state.removeMessage({
      conversationId: target.conversationId,
      messageId: target.id,
      lastMessage:
        current?.lastMessage?.id === target.id
          ? (remaining[remaining.length - 1] ?? null)
          : current?.lastMessage,
    });

    deleteMessage(target).catch(() => {
      // Puts back whatever the server still has.
      void loadThread(target.conversationId);
      toast("Couldn't delete the message. Try again.", { type: 'error' });
    });
  }, [selected]);

  const handleCopyText = useCallback(async () => {
    setSheetOpen(false);
    if (!selected?.body) return;
    await Clipboard.setStringAsync(selected.body);
    toast('Copied');
  }, [selected]);

  const saveFile = useCallback(async (message: ChatMessage | null) => {
    if (!message?.attachment) return;
    try {
      const where = await saveAttachment(message);
      if (where === 'gallery') toast('Saved to your gallery', { type: 'success' });
      else if (where === 'folder') toast('Saved', { type: 'success' });
    } catch (error) {
      toast(
        error instanceof Error && error.message === 'permission'
          ? 'Allow SyncVibe to add photos and videos in your phone settings'
          : "Couldn't save the file. Try again.",
        { type: 'error' }
      );
    }
  }, []);

  const handleSaveFile = useCallback(() => {
    setSheetOpen(false);
    void saveFile(selected);
  }, [selected, saveFile]);

  const handleOpenFile = useCallback(async () => {
    setSheetOpen(false);
    const target = selected;
    if (!target?.attachment) return;
    try {
      const { file, attachment } = await downloadToCache(target);
      await openFile(file, attachment.name || file.name);
    } catch (error) {
      toast(
        error instanceof Error && error.message === 'no-app'
          ? 'No app on this phone can open this file. Save it instead.'
          : "Couldn't open the file. Try again.",
        { type: 'error' }
      );
    }
  }, [selected]);

  const handleShowInfo = useCallback(() => setSheetView('info'), []);

  // The chat's profile, with what's set for this chat alone.
  const conversationId = conversation?.id;
  const savesToGallery = useMediaStore((s) =>
    conversationId == null ? false : s.galleryChats[conversationId] != null
  );
  const setChatGallery = useMediaStore((s) => s.setChatGallery);
  const handleOpenProfile = useCallback(() => {
    Keyboard.dismiss();
    setSheetView('profile');
    setSheetOpen(true);
  }, []);
  const toggleGallery = useCallback(
    async (on: boolean) => {
      if (conversationId == null) return;
      if (on && !(await allowGallery())) {
        toast('Allow SyncVibe to add photos and videos in your phone settings', {
          type: 'error',
        });
        return;
      }
      setChatGallery(conversationId, on);
    },
    [conversationId, setChatGallery]
  );

  const muted = Boolean(conversation?.muted);
  const blocked = Boolean(conversation?.blocked);
  const firstName = peerName.split(' ')[0] || 'them';
  const toggleMuted = useCallback(
    (on: boolean) => {
      if (conversationId == null) return;
      setMuted(conversationId, on).catch((error: Error) =>
        toast(error.message || "Couldn't change that. Try again.", { type: 'error' })
      );
    },
    [conversationId]
  );
  const changeBlocked = useCallback(
    (on: boolean) => {
      if (conversationId == null) return;
      setSheetOpen(false);
      setBlocked(conversationId, on)
        .then(() => toast(on ? `You blocked ${firstName}` : `You unblocked ${firstName}`))
        .catch((error: Error) =>
          toast(error.message || "Couldn't change that. Try again.", { type: 'error' })
        );
    },
    [conversationId, firstName]
  );

  const handleListScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setShowJumpToLatest(e.nativeEvent.contentOffset.y > JUMP_BUTTON_AFTER);
  }, []);

  // Only the two positions decide a tick, so a new message or a badge change elsewhere in the
  // conversation doesn't redraw the rows.
  const peerRead = conversation?.peerLastReadMessageId ?? 0;
  const peerDelivered = conversation?.peerLastDeliveredMessageId ?? 0;
  const statusOf = useCallback(
    (message: ChatMessage) =>
      message.id == null
        ? (message.status ?? 'sending')
        : message.id <= peerRead
          ? 'read'
          : message.id <= peerDelivered
            ? 'delivered'
            : 'sent',
    [peerRead, peerDelivered]
  );

  const renderItem = useCallback(
    ({ item }: { item: Row }) => {
      if (item.type === 'date') return <DateBubble date={item.date} />;
      if (item.type === 'unread') {
        return (
          <View style={styles.unreadLine} accessibilityRole='header'>
            <View style={[styles.unreadRule, { backgroundColor: colors.border }]} />
            <Text style={[styles.unreadText, { color: colors.mutedForeground }]}>
              {item.count === 1 ? '1 unread message' : `${item.count} unread messages`}
            </Text>
            <View style={[styles.unreadRule, { backgroundColor: colors.border }]} />
          </View>
        );
      }
      const isOwn = item.message.senderId === meId;
      return (
        <MessageBubble
          message={item.message}
          isOwn={isOwn}
          meId={meId}
          peerName={peerName}
          status={isOwn ? statusOf(item.message) : null}
          startsGroup={item.startsGroup}
          endsGroup={item.endsGroup}
          onOpenMedia={handleOpenMedia}
          onLongPress={handleLongPress}
          onReply={handleSwipeReply}
          onJump={jumpTo}
          highlighted={highlightId != null && item.message.id === highlightId}
          starred={item.message.id != null && Boolean(starredIds[item.message.id])}
          onCancel={discardMessage}
          onReact={handleReact}
          onRetry={retryMessage}
        />
      );
    },
    [
      meId,
      peerName,
      statusOf,
      handleOpenMedia,
      handleLongPress,
      handleSwipeReply,
      jumpTo,
      highlightId,
      starredIds,
      handleReact,
      colors,
    ]
  );

  const handleEndReached = useCallback(() => {
    const { activeId: current } = useChatStore.getState();
    if (current) void loadOlder(current);
  }, []);

  const jumpToLatest = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  const olderSpinner = useMemo(
    () =>
      thread.loadingOlder ? (
        <ActivityIndicator style={styles.older} color={colors.mutedForeground} />
      ) : null,
    [thread.loadingOlder, colors.mutedForeground]
  );

  const keyExtractor = useCallback(
    (item: Row) => (item.type === 'message' ? `msg-${item.message.clientId}` : item.id),
    []
  );

  const selectedIsOwn = selected?.senderId === meId;
  // GIFs, songs, calls and forwarded messages have no text of their own to change.
  const selectedEditable =
    !selected?.forwarded && ['text', 'image', 'file'].includes(selected?.type ?? '');
  const selectedStarred = selected?.id != null && Boolean(starredIds[selected.id]);
  const selectedPinned = selected?.id != null && pins.some((m) => m.id === selected.id);
  const selectedOnServer = selected?.id != null;
  const selectedStatus = selected ? messageStatus(selected, conversation) : null;
  const myReaction = selected?.reactions.find(
    (r) => meId != null && r.userIds.includes(meId)
  )?.emoji;
  const loading = thread.status === 'loading' || thread.status === 'idle';

  // Going back has been seen to freeze for seconds: time it (lib/perfTrace) to find out why.
  const startBackTrace = useCallback(() => {
    const list = messagesRef.current;
    const count = (test: (m: ChatMessage) => boolean) => list.filter(test).length;
    traceStart(
      'chat-back',
      `messages ${list.length}, gifs ${count((m) => m.type === 'gif')}, photos ${count(
        (m) => m.type !== 'gif' && (m.attachment?.kind ?? 'image') === 'image' && !!m.attachment
      )}, videos ${count((m) => m.attachment?.kind === 'video')}, audio ${count(
        (m) => m.attachment?.kind === 'audio'
      )}, songs ${count((m) => m.type === 'song')}, keyboard ${Keyboard.isVisible()}`
    );
  }, []);
  const goBack = useCallback(() => {
    startBackTrace();
    traceMark('press');
    router.back();
  }, [startBackTrace]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      startBackTrace();
      traceMark('system-back');
      return false;
    });
    return () => sub.remove();
  }, [startBackTrace]);
  useEffect(() => () => traceMark('chat-unmount'), []);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
      edges={['top']}
    >
      <MessageHeader
        onBack={goBack}
        onOpenProfile={conversation ? handleOpenProfile : undefined}
        onSearch={
          conversation
            ? () => {
                Keyboard.dismiss();
                setSearchOpen(true);
              }
            : undefined
        }
        user={conversation?.peer}
        isOnline={isOnline}
        isTyping={isTyping}
      />
      <PinnedBar pins={pins} meId={meId} onJump={jumpTo} />

      {/*
       * The conversation slides up with the keyboard as one piece (a transform, laid out once
       * when the keyboard has finished), the way chat apps move: padding it instead laid the
       * whole list out again on every frame of the keyboard. What slides above the header is
       * clipped here.
       */}
      <View style={styles.keyboardClip}>
        <KeyboardAvoidingView
          behavior='translate-with-padding'
          automaticOffset
          // The input keeps its gap over the navigation bar; the keyboard covers that bar, so
          // the slide stops short by the same amount and the input lands just over the keys.
          keyboardVerticalOffset={-(inputBottomGap - INPUT_GAP_OVER_KEYBOARD)}
          style={styles.container}
        >
          <View style={styles.container}>
            {loading ? (
              <View style={styles.centered}>
                <ActivityIndicator size='large' color={colors.primary} />
              </View>
            ) : thread.status === 'error' ? (
              <View style={styles.centered}>
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  Couldn't load messages
                </Text>
                <PressableScale
                  onPress={() => activeId && loadThread(activeId)}
                  scaleTo={BUTTON_PRESS_SCALE}
                  accessibilityRole='button'
                  style={[styles.retry, { borderColor: colors.border }]}
                >
                  <Text style={[styles.retryText, { color: colors.foreground }]}>Try again</Text>
                </PressableScale>
              </View>
            ) : messages.length === 0 ? (
              <View style={styles.centered}>
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  Say hello to {peerName.split(' ')[0] || 'them'}
                </Text>
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                  Your messages will appear here.
                </Text>
              </View>
            ) : (
              <FlatList
                ref={listRef}
                inverted
                data={rows}
                renderItem={renderItem}
                keyExtractor={keyExtractor}
                contentContainerStyle={styles.messageList}
                // Fewer rows kept drawn off screen: quicker to open, scroll and leave.
                initialNumToRender={15}
                maxToRenderPerBatch={10}
                windowSize={7}
                showsVerticalScrollIndicator={false}
                // Tapping a bubble's photo or retry works with the keyboard up; dragging puts it away.
                keyboardShouldPersistTaps='handled'
                keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
                onScroll={handleListScroll}
                scrollEventThrottle={100}
                // The list is upside down, so its end is the oldest message.
                onEndReached={handleEndReached}
                onEndReachedThreshold={0.4}
                onScrollToIndexFailed={handleScrollToIndexFailed}
                ListFooterComponent={olderSpinner}
              />
            )}

            {showJumpToLatest ? (
              <Animated.View entering={JUMP_ENTER} exiting={JUMP_EXIT} style={styles.jump}>
                <PressableScale
                  onPress={jumpToLatest}
                  scaleTo={BUTTON_PRESS_SCALE}
                  accessibilityRole='button'
                  accessibilityLabel='Go to latest message'
                  style={[
                    styles.jumpButton,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Ionicons name='chevron-down' size={20} color={colors.foreground} />
                </PressableScale>
              </Animated.View>
            ) : null}
          </View>

          {blocked ? (
            <View
              style={[
                styles.blockedBar,
                { borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 12) },
              ]}
            >
              <Text style={[styles.blockedText, { color: colors.mutedForeground }]}>
                You blocked {firstName}. Unblock them to send a message.
              </Text>
              <PressableScale
                onPress={() => changeBlocked(false)}
                scaleTo={BUTTON_PRESS_SCALE}
                accessibilityRole='button'
                style={[styles.retry, { borderColor: colors.border }]}
              >
                <Text style={[styles.retryText, { color: colors.foreground }]}>Unblock</Text>
              </PressableScale>
            </View>
          ) : null}
          {blocked ? null : (
            <ChatInput
              conversationId={activeId}
              onSend={handleSend}
              onTyping={handleTyping}
              onAttach={handleAttachment}
              onOpenGifs={handleOpenGifs}
              onSendVoice={handleSendVoice}
              files={files}
              onRemoveFile={handleRemoveFile}
              replyingTo={
                replyTo
                  ? {
                      name: replyTo.senderId === meId ? 'yourself' : peerName,
                      text:
                        replyTo.body ||
                        (replyTo.type === 'gif' ? 'GIF' : attachmentLabel(replyTo.attachment)) ||
                        'Message',
                    }
                  : null
              }
              onCancelReply={() => setReplyTo(null)}
              editing={
                editing
                  ? {
                      key: editing.clientId,
                      body: editing.body || '',
                      hasAttachment: Boolean(editing.attachment),
                    }
                  : null
              }
              onSaveEdit={handleSaveEdit}
              onCancelEdit={() => setEditing(null)}
            />
          )}

          <ChatSearchSheet
            isVisible={searchOpen}
            onClose={() => setSearchOpen(false)}
            conversationId={activeId}
            meId={meId}
            peerName={peerName}
            onPick={(message) => {
              setSearchOpen(false);
              if (message.id != null) void jumpTo(message.id);
            }}
          />

          <SendToChatSheet
            isVisible={forwarding != null}
            onClose={() => setForwarding(null)}
            title='Forward to…'
            subtitle={forwarding ? previewOf(forwarding, null) : undefined}
            excludeId={activeId}
            onPick={handleForwardTo}
          />

          <SongPickerSheet
            isVisible={songsOpen}
            onClose={() => setSongsOpen(false)}
            onPick={handleSendSong}
          />

          {gifsOpen ? (
            <GifPickerModal isOpen onClose={() => setGifsOpen(false)} onSelect={handleSendGif} />
          ) : null}

          {galleryIndex != null && photos.length > 0 ? (
            <ImageGallery
              photos={photos}
              initialIndex={Math.min(galleryIndex, photos.length - 1)}
              onClose={() => setGalleryIndex(null)}
            />
          ) : null}

          {playing?.attachment?.url ? (
            <VideoViewer
              uri={playing.attachment.url}
              title={playing.senderId === meId ? 'You' : peerName}
              subtitle={formatFullDateTime(playing.createdAt)}
              onClose={() => setPlaying(null)}
              onSave={() => void saveFile(playing)}
            />
          ) : null}

          <SwipeableModal isVisible={sheetOpen} onClose={closeSheet} dragAnywhere>
            {sheetView === 'profile' ? (
              <View style={styles.sheet}>
                <View style={styles.profile}>
                  <Avatar
                    name={conversation?.peer.name}
                    profilepic={conversation?.peer.profilepic ?? undefined}
                    size='lg'
                  />
                  <Text
                    style={[styles.profileName, { color: colors.foreground }]}
                    numberOfLines={1}
                  >
                    {peerName}
                  </Text>
                  {conversation?.peer.username ? (
                    <Text style={[styles.profileHandle, { color: colors.mutedForeground }]}>
                      @{conversation.peer.username}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.bleed}>
                  {conversation?.peer.userid ? (
                    <SettingsRow
                      icon='shuffle'
                      label='Make a Blend'
                      detail='A mix of both your tastes'
                      onPress={() => {
                        closeSheet();
                        router.push({
                          pathname: '/blend',
                          params: { userId: String(conversation.peer.userid) },
                        });
                      }}
                    />
                  ) : null}
                  <SettingsRow
                    icon='bell-off'
                    label='Mute notifications'
                    detail='Messages still arrive, quietly'
                    onPress={() => toggleMuted(!muted)}
                    trailing={
                      <Toggle
                        value={muted}
                        onValueChange={toggleMuted}
                        accessibilityLabel='Mute notifications'
                      />
                    }
                  />
                  <SettingsRow
                    icon='image'
                    label='Save to gallery'
                    detail='New photos and videos from this chat'
                    onPress={() => void toggleGallery(!savesToGallery)}
                    trailing={
                      <Toggle
                        value={savesToGallery}
                        onValueChange={(on) => void toggleGallery(on)}
                        accessibilityLabel='Save to gallery'
                      />
                    }
                  />
                </View>
                <Text style={[styles.sheetNote, { color: colors.mutedForeground }]}>
                  {savesToGallery
                    ? `Photos and videos ${peerName.split(' ')[0] || 'this person'} sends go to the SyncVibe album in your gallery. Videos wait for Wi-Fi.`
                    : 'Photos and videos from this chat stay in SyncVibe. Hold one to save it.'}
                </Text>
                <View style={styles.bleed}>
                  {blocked ? (
                    <SettingsRow
                      icon='user-check'
                      label={`Unblock ${firstName}`}
                      onPress={() => changeBlocked(false)}
                    />
                  ) : (
                    <SettingsRow
                      icon='slash'
                      label={`Block ${firstName}`}
                      destructive
                      onPress={() => setSheetView('confirm-block')}
                    />
                  )}
                </View>
              </View>
            ) : sheetView === 'confirm-block' ? (
              <View style={styles.sheet}>
                <Text style={[styles.confirmTitle, { color: colors.foreground }]}>
                  Block {peerName}?
                </Text>
                <Text style={[styles.confirmText, { color: colors.mutedForeground }]}>
                  They won't be able to message or call you, and they won't be told. You can't
                  message them either until you unblock them.
                </Text>
                <OptionItem
                  icon='ban-outline'
                  text={`Block ${firstName}`}
                  onPress={() => changeBlocked(true)}
                  color={colors.destructive}
                />
                <OptionItem icon='close-outline' text='Cancel' onPress={closeSheet} />
              </View>
            ) : sheetView === 'attach' ? (
              <View style={styles.sheet}>
                <OptionItem
                  icon='images-outline'
                  text='Photos and videos'
                  onPress={handlePickMedia}
                />
                <OptionItem icon='document-outline' text='Files' onPress={handlePickDocuments} />
                <OptionItem icon='musical-notes-outline' text='Song' onPress={handlePickSong} />
                <Text style={[styles.sheetNote, { color: colors.mutedForeground }]}>
                  Photos up to 25 MB, videos and archives up to 100 MB, documents and audio up to 50
                  MB. Only the people in this chat can open them.
                </Text>
              </View>
            ) : sheetView === 'options' ? (
              <View style={styles.sheet}>
                {selectedOnServer ? (
                  <View style={styles.reactionRow}>
                    {QUICK_REACTIONS.map((emoji) => (
                      <PressableScale
                        key={emoji}
                        onPress={() => {
                          setSheetOpen(false);
                          if (selected) handleReact(selected, emoji);
                        }}
                        scaleTo={BUTTON_PRESS_SCALE}
                        accessibilityRole='button'
                        accessibilityLabel={`React ${emoji}`}
                        accessibilityState={{ selected: myReaction === emoji }}
                        style={[
                          styles.reactionButton,
                          myReaction === emoji ? { backgroundColor: colors.raised } : null,
                        ]}
                      >
                        <Text style={styles.reactionEmoji}>{emoji}</Text>
                      </PressableScale>
                    ))}
                  </View>
                ) : null}
                {selectedOnServer ? (
                  <OptionItem icon='arrow-undo-outline' text='Reply' onPress={handleReply} />
                ) : null}
                {selectedOnServer && selected?.type !== 'call' ? (
                  <OptionItem icon='arrow-redo-outline' text='Forward' onPress={handleForward} />
                ) : null}
                {selectedOnServer && selected?.type !== 'call' ? (
                  <OptionItem
                    icon={selectedStarred ? 'star' : 'star-outline'}
                    text={selectedStarred ? 'Unstar' : 'Star'}
                    onPress={handleToggleStar}
                  />
                ) : null}
                {selectedOnServer && selected?.type !== 'call' && !blocked ? (
                  <OptionItem
                    icon={selectedPinned ? 'pin' : 'pin-outline'}
                    text={selectedPinned ? 'Unpin' : 'Pin'}
                    onPress={handleTogglePin}
                  />
                ) : null}
                {selected?.body && selected.type !== 'song' ? (
                  <OptionItem icon='copy-outline' text='Copy text' onPress={handleCopyText} />
                ) : null}
                {selected?.attachment && selectedOnServer && selected.attachment.kind === 'file' ? (
                  <OptionItem icon='open-outline' text='Open with…' onPress={handleOpenFile} />
                ) : null}
                {selected?.attachment && selectedOnServer && selected.type !== 'gif' ? (
                  <OptionItem
                    icon='download-outline'
                    text={
                      (selected.attachment.kind ?? 'image') === 'image' ||
                      selected.attachment.kind === 'video'
                        ? 'Save to gallery'
                        : 'Save to phone'
                    }
                    onPress={handleSaveFile}
                  />
                ) : null}
                {selectedIsOwn && selectedOnServer && selectedEditable ? (
                  <OptionItem
                    icon='pencil-outline'
                    text={selected?.body ? 'Edit' : 'Add a caption'}
                    onPress={handleStartEdit}
                  />
                ) : null}
                {selectedIsOwn && selectedOnServer ? (
                  <OptionItem
                    icon='information-circle-outline'
                    text='Message info'
                    onPress={handleShowInfo}
                  />
                ) : null}
                {selectedIsOwn ? (
                  <OptionItem
                    icon='trash-outline'
                    text='Delete'
                    onPress={handleDelete}
                    color={colors.destructive}
                  />
                ) : null}
              </View>
            ) : sheetView === 'confirm-delete' ? (
              <View style={styles.sheet}>
                <Text style={[styles.confirmTitle, { color: colors.foreground }]}>
                  Delete this message?
                </Text>
                <Text style={[styles.confirmText, { color: colors.mutedForeground }]}>
                  It will be removed for both of you. This can't be undone.
                </Text>
                <OptionItem
                  icon='trash-outline'
                  text='Delete for everyone'
                  onPress={handleConfirmDelete}
                  color={colors.destructive}
                />
                <OptionItem icon='close-outline' text='Cancel' onPress={closeSheet} />
              </View>
            ) : (
              <View style={styles.sheet}>
                <InfoRow
                  icon='check'
                  label='Sent'
                  value={formatFullDateTime(selected?.createdAt)}
                />
                <InfoRow
                  icon='check-all'
                  label='Delivered'
                  value={
                    selectedStatus === 'delivered' || selectedStatus === 'read'
                      ? 'Delivered'
                      : 'Not yet'
                  }
                />
                <InfoRow
                  icon='check-all'
                  label='Read'
                  value={
                    selectedStatus !== 'read'
                      ? 'Not yet'
                      : // The time is known only for the latest message the other person has read.
                        (selected?.id === conversation?.peerLastReadMessageId &&
                          formatFullDateTime(conversation?.peerLastReadAt)) ||
                        'Read'
                  }
                />
                {selected?.editedAt ? (
                  <InfoRow
                    icon='pencil-outline'
                    label='Edited'
                    value={formatFullDateTime(selected.editedAt)}
                  />
                ) : null}
              </View>
            )}
          </SwipeableModal>
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
};

const InfoRow = ({ icon, label, value }: { icon: any; label: string; value: string }) => {
  const { colors } = useTheme();
  return (
    <View style={styles.infoRow}>
      <MaterialCommunityIcons name={icon} size={20} color={colors.mutedForeground} />
      <View>
        <Text style={[styles.infoLabel, { color: colors.foreground }]}>{label}</Text>
        <Text style={[styles.infoValue, { color: colors.mutedForeground }]}>{value}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  keyboardClip: { flex: 1, overflow: 'hidden' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyTitle: { fontSize: 17, fontWeight: '600', letterSpacing: -0.2 },
  emptyText: { fontSize: 14, marginTop: 4 },
  retry: {
    marginTop: 14,
    height: 40,
    paddingHorizontal: 18,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: { fontSize: 14, fontWeight: '600' },
  messageList: { paddingHorizontal: 12, paddingVertical: 12 },
  older: { paddingVertical: 16 },
  blockedBar: {
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
    paddingHorizontal: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  blockedText: { fontSize: 13, textAlign: 'center' },
  unreadLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 18,
    marginBottom: 6,
  },
  unreadRule: { flex: 1, height: StyleSheet.hairlineWidth },
  unreadText: { fontSize: 12, fontWeight: '600' },
  jump: { position: 'absolute', right: 12, bottom: 10 },
  jumpButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  sheet: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 8 },
  sheetNote: { fontSize: 12.5, lineHeight: 17, paddingHorizontal: 12, paddingTop: 6 },
  // Lines the row's icon up with the note under it.
  bleed: { marginHorizontal: -8 },
  profile: { alignItems: 'center', gap: 4, paddingTop: 4, paddingBottom: 16 },
  profileName: { fontSize: 20, fontWeight: '700', letterSpacing: -0.3, marginTop: 8 },
  profileHandle: { fontSize: 14 },
  reactionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  reactionButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactionEmoji: { fontSize: 26 },
  confirmTitle: { fontSize: 17, fontWeight: '600', paddingHorizontal: 12, paddingTop: 4 },
  confirmText: { fontSize: 14, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 8 },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  infoLabel: { fontSize: 15, fontWeight: '600' },
  infoValue: { fontSize: 13, marginTop: 2 },
});

/**
 * The one conversation screen. Opening another conversation while it is open switches it in place
 * (lib/chatScreen), and the key starts that conversation fresh: no draft, reply or sheet carried
 * over from the last one.
 */
const ConversationScreen = () => {
  const activeId = useChatStore((s) => s.activeId);

  // Leaving the screen closes the conversation, so new messages count as unread again.
  useEffect(() => {
    const unregister = registerConversationScreen();
    return () => {
      traceMark('screen-unmount');
      unregister();
      useChatStore.getState().setActive(null);
    };
  }, []);

  return <ChatWithUser key={activeId ?? 'none'} />;
};

export default ConversationScreen;
