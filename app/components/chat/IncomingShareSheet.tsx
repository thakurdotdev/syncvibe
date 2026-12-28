import SwipeableModal, { SheetFlatList } from '@/components/SwipeableModal';
import { Button } from '@/components/ui/button';
import { CachedImage } from '@/components/ui/CachedImage';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import {
  fileIcon,
  formatBytes,
  formatDuration,
  LIMITS,
  MAX_FILES_AT_ONCE,
  typeLabel,
} from '@/lib/attachments';
import {
  MAX_MESSAGE_LENGTH,
  openConversationWith,
  refreshConversations,
  sendMessage,
  type PickedFile,
} from '@/lib/chat';
import { prepareDocuments } from '@/lib/chatFiles';
import { openConversation } from '@/lib/chatScreen';
import {
  BUTTON_PRESS_SCALE,
  EASE_OUT,
  LIST_PRESS_DELAY,
  ROW_PRESS_SCALE,
  STATE,
} from '@/lib/motion';
import { recentTargets, shortcutChat } from '@/lib/shareTargets';
import { incomingShare } from '@/modules/incoming-share';
import { useChatStore, type Peer } from '@/stores/chatStore';
import { api } from '@/utils/hooks/useApi';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  interpolate,
  LinearTransition,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  ZoomOut,
} from 'react-native-reanimated';
import Avatar from './Avatar';

type Person = Pick<Peer, 'userid' | 'name' | 'username' | 'profilepic'>;
type Share = { person?: Person; id: string; text: string; files: PickedFile[] };
type SendPhase = 'idle' | 'sending' | 'sent';

const CHAR_COUNTER_AT = MAX_MESSAGE_LENGTH - 200;
const SENT_HOLD_MS = 420;

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name.trim();

function discard(files: { uri: string }[]) {
  for (const file of files) {
    try {
      new File(file.uri).delete();
    } catch {
      // Android may already have reclaimed the cache entry.
    }
  }
}

export function ShareShortcuts({ userId }: { userId: number | null }) {
  const me = useChatStore((s) => s.meId);
  const loaded = useChatStore((s) => s.conversationsLoaded);
  const conversations = useChatStore((s) => s.conversations);
  const published = useRef<string | null>(null);
  useEffect(() => {
    if (!incomingShare || (userId && (!loaded || me !== userId))) return;
    const targets = userId ? recentTargets(userId, conversations, Date.now()) : [];
    // Presence and read receipts also change conversations. Avoid Android's publication rate limit.
    const key = JSON.stringify(targets);
    if (key === published.current) return;
    published.current = key;
    void incomingShare
      .updateShortcuts(
        targets.map((t) => t.id),
        targets.map((t) => t.name),
        targets.map((t) => t.avatar)
      )
      .catch(() => {
        published.current = null;
      });
  }, [me, loaded, conversations, userId]);
  return null;
}

async function resolveShortcut(userId: number, id: string) {
  if (!id) return;
  const lookup = () => {
    const state = useChatStore.getState();
    if (state.meId === userId) return shortcutChat(userId, state.conversations, id, Date.now());
  };
  const cached = lookup();
  if (cached) return cached;
  await refreshConversations();
  return lookup();
}

export default function IncomingShareSheet({ userId }: { userId: number }) {
  const me = useChatStore((s) => s.meId);
  const [share, setShare] = useState<Share | null>(null);
  const current = useRef<Share | null>(null);

  useEffect(() => {
    if (!incomingShare || me !== userId) return;
    const native = incomingShare;
    let sequence = 0;
    async function receive() {
      const id = ++sequence;
      if (current.current) {
        discard(current.current.files);
        current.current = null;
        setShare(null);
      }
      let copies: { uri: string }[] = [];
      try {
        const result = await native.take(MAX_FILES_AT_ONCE, Math.max(...Object.values(LIMITS)));
        if (!result) return;
        if ('error' in result) {
          if (id === sequence) toast(result.error, { type: 'error' });
          return;
        }
        if ('open' in result) {
          const chat = await resolveShortcut(userId, result.open);
          if (id === sequence && chat) openConversation(chat.id);
          return;
        }
        copies = result.files;
        const { files, problems } = await prepareDocuments(result.files, MAX_FILES_AT_ONCE);
        if (id !== sequence) return;
        if (problems.length || (!files.length && !result.text.trim())) {
          toast(problems[0] ?? 'Nothing to share', { type: 'error' });
          return;
        }
        const chat = await resolveShortcut(userId, result.shortcut);
        if (id !== sequence) return;
        current.current = { id: randomUUID(), text: result.text, files, person: chat?.peer };
        setShare(current.current);
        copies = [];
      } catch {
        if (id === sequence)
          toast("Couldn't read this share. Try sharing it again.", { type: 'error' });
      } finally {
        discard(copies);
      }
    }
    const listener = native.addListener('share', receive);
    void receive();
    return () => {
      sequence++;
      listener.remove();
      if (current.current) discard(current.current.files);
      current.current = null;
    };
  }, [me, userId]);

  if (!share || me !== userId) return null;
  return (
    <SharePicker
      key={share.id}
      share={share}
      userId={userId}
      isCurrent={() => current.current === share && useChatStore.getState().meId === userId}
      close={(sent) => {
        if (current.current !== share) return;
        // The upload queue keeps its cache copies for retries.
        discard(share.files.filter((file) => !sent?.includes(file)));
        current.current = null;
        setShare(null);
      }}
    />
  );
}

function SharePicker({
  share,
  userId,
  isCurrent,
  close,
}: {
  share: Share;
  userId: number;
  isCurrent: () => boolean;
  close: (sent?: PickedFile[]) => void;
}) {
  const { colors } = useTheme();
  const { height, width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const conversations = useChatStore((s) => s.conversations);
  const presence = useChatStore((s) => s.presence);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Person[]>([]);
  const [status, setStatus] = useState('');
  const [selectedPeople, setSelectedPeople] = useState<Person[]>(
    share.person ? [share.person] : []
  );
  const [multi, setMulti] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(Boolean(share.person));
  const [body, setBody] = useState(share.text);
  const [files, setFiles] = useState(share.files);
  const [removed, setRemoved] = useState<PickedFile | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [sendError, setSendError] = useState(false);
  const [sendPhase, setSendPhase] = useState<SendPhase>('idle');

  const searchInputRef = useRef<TextInput>(null);
  const busy = useRef(false);
  const sentFilesRef = useRef<PickedFile[] | undefined>(undefined);
  const finishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const term = query.trim();
  const isReview = reviewOpen && selectedPeople.length > 0;
  const pickHeight = Math.min(height * 0.8, 590);
  const reviewHeight = Math.min(height * 0.7, 488);

  const progress = useSharedValue(isReview ? 1 : 0);
  const sendPop = useSharedValue(1);

  useEffect(() => {
    progress.set(
      reduced
        ? isReview
          ? 1
          : 0
        : withTiming(isReview ? 1 : 0, { duration: 280, easing: EASE_OUT })
    );
  }, [isReview, progress, reduced]);

  useEffect(() => {
    void refreshConversations();
    return () => {
      if (finishTimer.current) clearTimeout(finishTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!term) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get<{ users: Person[] }>('/api/user/search', {
          params: { name: term },
          signal: controller.signal,
          validateStatus: (code) => code === 200 || code === 404,
        });
        if (!controller.signal.aborted) {
          setResults(data.users ?? []);
          setStatus('No matches');
        }
      } catch {
        if (!controller.signal.aborted) setStatus("Couldn't search people. Try again.");
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term]);

  const sheetHeightStyle = useAnimatedStyle(() => ({
    height: interpolate(progress.get(), [0, 1], [pickHeight, reviewHeight]),
  }));

  const pickPaneStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.7], [1, 0]),
    transform: [{ translateX: interpolate(progress.get(), [0, 1], [0, -width * 0.16]) }],
  }));

  const reviewPaneStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0.3, 1], [0, 1]),
    transform: [{ translateX: interpolate(progress.get(), [0, 1], [width * 0.16, 0]) }],
  }));

  const sendButtonStyle = useAnimatedStyle(() => ({
    transform: [{ scale: sendPop.get() }],
  }));

  const blockedIds = useMemo(
    () => new Set(conversations.filter((c) => c.blocked).map((c) => Number(c.peer.userid))),
    [conversations]
  );
  const isOnline = (id: number | string) =>
    !blockedIds.has(Number(id)) && Boolean(presence[Number(id)]?.online);

  const openChats = useMemo(
    () => conversations.filter((c) => !c.blocked).map((c) => c.peer),
    [conversations]
  );
  const recents = useMemo(() => openChats.slice(0, 4), [openChats]);
  const known = useMemo(
    () => new Set(conversations.map((c) => Number(c.peer.userid))),
    [conversations]
  );

  const people: Person[] = openChats.filter(
    (p) =>
      !term ||
      [p.name, p.username].some((value) => value?.toLowerCase().includes(term.toLowerCase()))
  );
  if (term) {
    people.push(
      ...results.filter((p) => Number(p.userid) !== userId && !known.has(Number(p.userid)))
    );
  }

  const isPicked = (id: number | string) =>
    selectedPeople.some((item) => Number(item.userid) === Number(id));

  function selectPerson(next: Person) {
    setSendError(false);
    setSendPhase('idle');
    if (multi) {
      setSelectedPeople((prev) =>
        prev.some((item) => Number(item.userid) === Number(next.userid))
          ? prev.filter((item) => Number(item.userid) !== Number(next.userid))
          : [...prev, next]
      );
      return;
    }
    Keyboard.dismiss();
    setSelectedPeople([next]);
    setReviewOpen(true);
  }

  function removeFile(target: PickedFile) {
    if (busy.current) return;
    setRemoved(target);
    setFiles((list) => list.filter((file) => file.key !== target.key));
  }

  function undoRemove() {
    if (!removed || busy.current) return;
    const restore = removed;
    setRemoved(null);
    setFiles((list) => {
      if (list.some((f) => f.key === restore.key)) return list;
      const order = new Map(share.files.map((f, index) => [f.key, index]));
      return [...list, restore].sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
    });
  }

  async function send() {
    if (selectedPeople.length === 0 || busy.current || !isCurrent()) return;
    busy.current = true;
    setSendPhase('sending');
    setSendError(false);
    try {
      const recipients = [...selectedPeople];
      const settled = await Promise.allSettled(
        recipients.map(async (target) => {
          const chat =
            conversations.find((c) => c.peer.userid === target.userid) ??
            (await openConversationWith(target.userid));
          if (chat.blocked) throw new Error('Blocked');
          return chat;
        })
      );
      if (!isCurrent()) return;
      const chats = settled
        .filter(
          (r): r is PromiseFulfilledResult<(typeof conversations)[number]> =>
            r.status === 'fulfilled'
        )
        .map((r) => r.value);
      if (chats.length === 0) throw new Error('No chats available');
      for (const chat of chats) {
        sendMessage(chat.id, { body, files });
      }
      sentFilesRef.current = files;
      setSendPhase('sent');
      if (!reduced) {
        sendPop.set(
          withSequence(
            withTiming(0.96, { duration: 80, easing: EASE_OUT }),
            withSpring(1, { duration: 280, dampingRatio: 0.72 })
          )
        );
      }
      finishTimer.current = setTimeout(
        () => {
          if (!isCurrent()) return;
          close(files);
          if (recipients.length === 1 && chats.length === 1) {
            openConversation(chats[0].id);
          } else if (chats.length === recipients.length) {
            toast(`Sent to ${chats.length} people`, { type: 'success' });
          } else {
            toast(`Sent to ${chats.length} of ${recipients.length} people`);
          }
        },
        reduced ? 120 : SENT_HOLD_MS
      );
    } catch {
      busy.current = false;
      if (isCurrent()) {
        setSendPhase('idle');
        setSendError(true);
      }
    }
  }

  const trimmedLength = body.trim().length;
  const tooLong = trimmedLength > MAX_MESSAGE_LENGTH;
  const emptyDraft = trimmedLength === 0 && files.length === 0;
  const firstFile = files[0];
  const singleRecipient = selectedPeople.length === 1 ? selectedPeople[0] : null;
  const recipientLabel = singleRecipient
    ? firstName(singleRecipient.name)
    : `${selectedPeople.length} people`;
  const recipientSummary =
    selectedPeople.length <= 2
      ? selectedPeople.map((p) => firstName(p.name)).join(', ')
      : `${selectedPeople
          .slice(0, 2)
          .map((p) => firstName(p.name))
          .join(', ')} +${selectedPeople.length - 2}`;

  const clipTitle = firstFile
    ? files.length === 1
      ? firstFile.name
      : `${firstFile.name} + ${files.length - 1} more`
    : 'Shared text';
  const clipSub = body.trim() || 'Ready to send';
  const listHeading = term
    ? people.length
      ? `${people.length} ${people.length === 1 ? 'result' : 'results'}`
      : ''
    : 'All chats';

  const handleClose = () => close(sentFilesRef.current);
  const sendDisabled = sendPhase !== 'idle' || tooLong || emptyDraft;

  return (
    <SwipeableModal isVisible onClose={handleClose} maxHeight={height * 0.88}>
      <Animated.View style={[styles.stage, sheetHeightStyle]}>
        {/* Pane 1: Share to */}
        <Animated.View
          pointerEvents={isReview ? 'none' : 'auto'}
          accessibilityElementsHidden={isReview}
          importantForAccessibility={isReview ? 'no-hide-descendants' : 'auto'}
          style={[styles.pane, pickPaneStyle]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.foreground }]}>Share to</Text>
            <View style={styles.headerActions}>
              <PressableScale
                scaleTo={BUTTON_PRESS_SCALE}
                onPress={() => {
                  setMulti((on) => {
                    if (on) setSelectedPeople([]);
                    return !on;
                  });
                }}
                accessibilityRole='button'
                accessibilityState={{ selected: multi }}
                accessibilityLabel={multi ? 'Switch to single recipient' : 'Select multiple people'}
                hitSlop={6}
                style={[
                  styles.multiPill,
                  multi ? { backgroundColor: colors.primary } : { backgroundColor: colors.raised },
                ]}
              >
                <Ionicons
                  name='people-outline'
                  size={14}
                  color={multi ? colors.primaryForeground : colors.foreground}
                />
                <Text
                  style={[
                    styles.multiText,
                    { color: multi ? colors.primaryForeground : colors.foreground },
                  ]}
                >
                  {multi ? 'Cancel' : 'Multi'}
                </Text>
              </PressableScale>
              <PressableScale
                scaleTo={BUTTON_PRESS_SCALE}
                onPress={handleClose}
                accessibilityRole='button'
                accessibilityLabel='Close'
                hitSlop={8}
                style={[styles.orb, { backgroundColor: colors.raised }]}
              >
                <Ionicons name='close' size={18} color={colors.foreground} />
              </PressableScale>
            </View>
          </View>

          <View
            style={[
              styles.clipBar,
              { backgroundColor: colors.raised, borderColor: colors.hairline },
            ]}
          >
            {firstFile ? (
              firstFile.kind === 'image' ? (
                <CachedImage source={{ uri: firstFile.uri }} style={styles.clipThumb} />
              ) : (
                <View
                  style={[
                    styles.clipThumbIcon,
                    { backgroundColor: colors.card, borderColor: colors.hairline },
                  ]}
                >
                  <MaterialCommunityIcons
                    name={
                      (firstFile.kind === 'video'
                        ? 'play-circle-outline'
                        : fileIcon(firstFile.name, firstFile.kind)) as any
                    }
                    size={18}
                    color={colors.foreground}
                  />
                </View>
              )
            ) : null}
            <View style={styles.clipText}>
              <Text style={[styles.clipTitle, { color: colors.foreground }]} numberOfLines={1}>
                {clipTitle}
              </Text>
              <Text style={[styles.clipSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                {clipSub}
              </Text>
            </View>
            {files.length > 0 && (
              <View
                style={[
                  styles.clipCount,
                  { backgroundColor: colors.card, borderColor: colors.hairline },
                ]}
              >
                <Text style={[styles.clipCountText, { color: colors.mutedForeground }]}>
                  {files.length} {files.length === 1 ? 'file' : 'files'}
                </Text>
              </View>
            )}
          </View>

          <View
            style={[
              styles.searchRow,
              {
                backgroundColor: searchFocused ? colors.card : colors.raised,
                borderColor: searchFocused ? colors.border : 'transparent',
              },
            ]}
          >
            <Ionicons name='search' size={16} color={colors.mutedForeground} />
            <TextInput
              ref={searchInputRef}
              value={query}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              onChangeText={(value) => {
                if (value.trim() !== term) {
                  setResults([]);
                  setStatus('Searching…');
                }
                setQuery(value);
              }}
              placeholder='Search people'
              autoCapitalize='none'
              autoCorrect={false}
              returnKeyType='search'
              placeholderTextColor={colors.mutedForeground}
              style={[styles.searchInput, { color: colors.foreground }]}
            />
            {query.length > 0 && (
              <PressableScale
                scaleTo={BUTTON_PRESS_SCALE}
                onPress={() => {
                  setQuery('');
                  setResults([]);
                  setStatus('');
                  searchInputRef.current?.focus();
                }}
                hitSlop={8}
                accessibilityRole='button'
                accessibilityLabel='Clear search'
                style={[styles.clearBtn, { backgroundColor: colors.mutedForeground }]}
              >
                <Ionicons name='close' size={12} color={colors.card} />
              </PressableScale>
            )}
          </View>

          {!term && recents.length > 0 && (
            <>
              <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>Recent</Text>
              <View style={styles.recentsRow}>
                {recents.map((item) => {
                  const picked = multi && isPicked(item.userid);
                  return (
                    <PressableScale
                      key={String(item.userid)}
                      scaleTo={BUTTON_PRESS_SCALE}
                      onPress={() => selectPerson(item)}
                      accessibilityRole={multi ? 'checkbox' : 'button'}
                      accessibilityState={multi ? { checked: picked } : undefined}
                      accessibilityLabel={`Share to ${item.name}`}
                      style={styles.recentItem}
                    >
                      <View style={styles.recentAvatarWrap}>
                        <Avatar
                          name={item.name}
                          profilepic={item.profilepic ?? undefined}
                          size='md'
                          isOnline={!multi && isOnline(item.userid)}
                        />
                        {picked && (
                          <View
                            style={[
                              styles.recentCheck,
                              { backgroundColor: colors.primary, borderColor: colors.card },
                            ]}
                          >
                            <Ionicons name='checkmark' size={12} color={colors.primaryForeground} />
                          </View>
                        )}
                      </View>
                      <Text
                        style={[styles.recentName, { color: colors.foreground }]}
                        numberOfLines={1}
                      >
                        {firstName(item.name)}
                      </Text>
                    </PressableScale>
                  );
                })}
              </View>
            </>
          )}

          <SheetFlatList
            data={people}
            keyExtractor={(p) => String(p.userid)}
            keyboardShouldPersistTaps='handled'
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
            ListHeaderComponent={
              listHeading ? (
                <Text
                  style={[
                    styles.sectionLabel,
                    styles.listHeading,
                    { color: colors.mutedForeground },
                  ]}
                >
                  {listHeading}
                </Text>
              ) : null
            }
            ListEmptyComponent={
              <Text style={[styles.empty, { color: colors.mutedForeground }]}>
                {term ? status : 'Search for someone to start a chat.'}
              </Text>
            }
            renderItem={({ item }) => {
              const picked = multi && isPicked(item.userid);
              return (
                <PressableScale
                  scaleTo={ROW_PRESS_SCALE}
                  unstable_pressDelay={LIST_PRESS_DELAY}
                  onPress={() => selectPerson(item)}
                  accessibilityRole={multi ? 'checkbox' : 'button'}
                  accessibilityState={multi ? { checked: picked } : undefined}
                  accessibilityLabel={`Share to ${item.name}`}
                  style={[styles.personRow, picked ? { backgroundColor: colors.raised } : null]}
                >
                  <Avatar
                    name={item.name}
                    profilepic={item.profilepic ?? undefined}
                    size='sm'
                    isOnline={isOnline(item.userid)}
                  />
                  <View style={styles.personText}>
                    <Text
                      style={[styles.personName, { color: colors.foreground }]}
                      numberOfLines={1}
                    >
                      {item.name}
                    </Text>
                    {item.username ? (
                      <Text
                        style={[styles.personSub, { color: colors.mutedForeground }]}
                        numberOfLines={1}
                      >
                        @{item.username}
                      </Text>
                    ) : null}
                  </View>
                  {multi ? (
                    <View
                      style={[
                        styles.rowCheck,
                        picked
                          ? { backgroundColor: colors.primary, borderColor: colors.primary }
                          : { borderColor: colors.border },
                      ]}
                    >
                      {picked ? (
                        <Ionicons name='checkmark' size={14} color={colors.primaryForeground} />
                      ) : null}
                    </View>
                  ) : (
                    <Ionicons
                      name='chevron-forward'
                      size={16}
                      color={colors.mutedForeground}
                      style={styles.personChev}
                    />
                  )}
                </PressableScale>
              );
            }}
          />
          {multi && selectedPeople.length > 0 && (
            <Button
              style={styles.sendButton}
              title={`Next (${selectedPeople.length})`}
              icon={<Ionicons name='arrow-forward' size={16} color={colors.primaryForeground} />}
              iconPosition='right'
              onPress={() => {
                Keyboard.dismiss();
                setSendError(false);
                setSendPhase('idle');
                setReviewOpen(true);
              }}
            />
          )}
        </Animated.View>

        {/* Pane 2: Review & send */}
        <Animated.View
          pointerEvents={isReview ? 'auto' : 'none'}
          accessibilityElementsHidden={!isReview}
          importantForAccessibility={isReview ? 'auto' : 'no-hide-descendants'}
          style={[styles.pane, reviewPaneStyle]}
        >
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <PressableScale
                scaleTo={BUTTON_PRESS_SCALE}
                disabled={sendPhase !== 'idle'}
                onPress={() => {
                  if (!busy.current) {
                    Keyboard.dismiss();
                    setReviewOpen(false);
                  }
                }}
                accessibilityRole='button'
                accessibilityLabel='Back to recipients'
                hitSlop={8}
                style={[styles.orb, { backgroundColor: colors.raised }]}
              >
                <Ionicons name='chevron-back' size={18} color={colors.foreground} />
              </PressableScale>
              <Text style={[styles.title, { color: colors.foreground }]}>Send message</Text>
            </View>
            <PressableScale
              scaleTo={BUTTON_PRESS_SCALE}
              onPress={handleClose}
              accessibilityRole='button'
              accessibilityLabel='Close'
              hitSlop={8}
              style={[styles.orb, { backgroundColor: colors.raised }]}
            >
              <Ionicons name='close' size={18} color={colors.foreground} />
            </PressableScale>
          </View>

          {selectedPeople.length > 0 && (
            <PressableScale
              scaleTo={ROW_PRESS_SCALE}
              disabled={sendPhase !== 'idle'}
              onPress={() => {
                if (!busy.current) {
                  Keyboard.dismiss();
                  setReviewOpen(false);
                }
              }}
              accessibilityRole='button'
              accessibilityLabel={`Sending to ${recipientSummary}. Tap to change recipients`}
              style={[
                styles.toChip,
                { backgroundColor: colors.raised, borderColor: colors.hairline },
              ]}
            >
              <Text style={[styles.toLabel, { color: colors.mutedForeground }]}>To</Text>
              <View style={styles.toAvatars}>
                {selectedPeople.slice(0, 3).map((item, index) => (
                  <View
                    key={String(item.userid)}
                    style={[
                      index > 0 ? styles.toAvatarOverlap : null,
                      { borderColor: colors.raised },
                    ]}
                  >
                    <Avatar
                      name={item.name}
                      profilepic={item.profilepic ?? undefined}
                      size='sm'
                      isOnline={singleRecipient ? isOnline(item.userid) : false}
                    />
                  </View>
                ))}
              </View>
              <View style={styles.toInfo}>
                <Text style={[styles.toName, { color: colors.foreground }]} numberOfLines={1}>
                  {singleRecipient ? singleRecipient.name : recipientSummary}
                </Text>
                {singleRecipient?.username ? (
                  <Text
                    style={[styles.toHandle, { color: colors.mutedForeground }]}
                    numberOfLines={1}
                  >
                    @{singleRecipient.username}
                  </Text>
                ) : !singleRecipient ? (
                  <Text style={[styles.toHandle, { color: colors.mutedForeground }]}>
                    {selectedPeople.length} recipients
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.toChange, { color: colors.mutedForeground }]}>Change</Text>
            </PressableScale>
          )}

          {files.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.mediaScroll}
              contentContainerStyle={styles.mediaRow}
            >
              {files.map((file) => (
                <MediaCard
                  key={file.key}
                  file={file}
                  disabled={sendPhase !== 'idle'}
                  reduced={Boolean(reduced)}
                  onRemove={() => removeFile(file)}
                />
              ))}
            </ScrollView>
          )}

          {removed && sendPhase === 'idle' && (
            <PressableScale
              scaleTo={PRESS_UNDO_SCALE}
              onPress={undoRemove}
              accessibilityRole='button'
              accessibilityLabel={`Undo removing ${removed.name}`}
              style={[
                styles.undoChip,
                { backgroundColor: colors.raised, borderColor: colors.hairline },
              ]}
            >
              <Text style={[styles.undoText, { color: colors.mutedForeground }]} numberOfLines={1}>
                Removed {removed.name} ·{' '}
                <Text style={{ color: colors.foreground, fontWeight: '600' }}>Undo</Text>
              </Text>
            </PressableScale>
          )}

          <View
            style={[
              styles.composer,
              {
                backgroundColor: composerFocused ? colors.card : colors.raised,
                borderColor: composerFocused ? colors.border : colors.hairline,
              },
            ]}
          >
            <TextInput
              multiline
              editable={sendPhase === 'idle'}
              value={body}
              onChangeText={setBody}
              onFocus={() => setComposerFocused(true)}
              onBlur={() => setComposerFocused(false)}
              placeholder='Add a message…'
              placeholderTextColor={colors.mutedForeground}
              style={[styles.composerInput, { color: colors.foreground }]}
            />
            {(sendError || tooLong || emptyDraft || trimmedLength >= CHAR_COUNTER_AT) && (
              <View style={styles.composerFoot}>
                <Text
                  style={[
                    styles.footHint,
                    { color: sendError || tooLong ? colors.destructive : colors.mutedForeground },
                  ]}
                  numberOfLines={1}
                >
                  {sendError
                    ? 'Couldn’t open this chat. Try again.'
                    : tooLong
                      ? `Shorten to ${MAX_MESSAGE_LENGTH} characters`
                      : emptyDraft
                        ? 'Add text or restore a file to send'
                        : ''}
                </Text>
                {trimmedLength >= CHAR_COUNTER_AT && (
                  <Text
                    style={[
                      styles.charCount,
                      { color: tooLong ? colors.destructive : colors.mutedForeground },
                    ]}
                  >
                    {trimmedLength} / {MAX_MESSAGE_LENGTH}
                  </Text>
                )}
              </View>
            )}
          </View>

          <Animated.View style={sendButtonStyle}>
            <Button
              style={styles.sendButton}
              title={
                sendPhase === 'sent'
                  ? `Sent to ${recipientLabel}`
                  : sendPhase === 'sending'
                    ? 'Sending…'
                    : `Send to ${recipientLabel}`
              }
              isLoading={sendPhase === 'sending'}
              disabled={sendDisabled}
              iconPosition={sendPhase === 'sent' ? 'left' : 'right'}
              icon={
                sendPhase === 'sent' ? (
                  <Ionicons name='checkmark' size={18} color={colors.primaryForeground} />
                ) : sendPhase === 'idle' ? (
                  <Ionicons name='send' size={15} color={colors.primaryForeground} />
                ) : undefined
              }
              onPress={send}
            />
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </SwipeableModal>
  );
}

const PRESS_UNDO_SCALE = 0.96;

function MediaCard({
  file,
  disabled,
  reduced,
  onRemove,
}: {
  file: PickedFile;
  disabled: boolean;
  reduced: boolean;
  onRemove: () => void;
}) {
  const { colors } = useTheme();
  const isVideo = file.kind === 'video';
  const meta =
    isVideo && file.durationSec
      ? `${formatDuration(file.durationSec)} · ${formatBytes(file.size)}`
      : `${typeLabel(file.name)} · ${formatBytes(file.size)}`;

  return (
    <Animated.View
      layout={reduced ? undefined : LinearTransition.duration(STATE.duration).easing(EASE_OUT)}
      exiting={reduced ? undefined : ZoomOut.duration(160).easing(EASE_OUT)}
      style={styles.mediaItem}
    >
      {file.kind === 'image' ? (
        <View style={styles.photoCard}>
          <CachedImage source={{ uri: file.uri }} style={styles.photoImage} />
          <View style={styles.photoTag}>
            <Text style={styles.photoTagText}>{formatBytes(file.size)}</Text>
          </View>
        </View>
      ) : (
        <View
          style={[styles.docCard, { backgroundColor: colors.raised, borderColor: colors.hairline }]}
        >
          <View
            style={[styles.docIcon, { backgroundColor: colors.card, borderColor: colors.hairline }]}
          >
            <MaterialCommunityIcons
              name={(isVideo ? 'play-circle-outline' : fileIcon(file.name, file.kind)) as any}
              size={18}
              color={colors.foreground}
            />
          </View>
          <View>
            <Text style={[styles.docName, { color: colors.foreground }]} numberOfLines={1}>
              {file.name}
            </Text>
            <Text style={[styles.docMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
              {meta}
            </Text>
          </View>
        </View>
      )}
      {!disabled && (
        <PressableScale
          scaleTo={BUTTON_PRESS_SCALE}
          onPress={onRemove}
          hitSlop={8}
          accessibilityRole='button'
          accessibilityLabel={`Remove ${file.name}`}
          style={[
            styles.removeBtn,
            { backgroundColor: colors.foreground, borderColor: colors.card },
          ]}
        >
          <Ionicons name='close' size={12} color={colors.card} />
        </PressableScale>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  stage: { width: '100%', overflow: 'hidden', position: 'relative' },
  pane: {
    ...StyleSheet.absoluteFill,
    paddingHorizontal: 16,
    paddingBottom: 18,
    gap: 11,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 36,
    gap: 8,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  multiPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 16,
  },
  multiText: { fontSize: 12.5, fontWeight: '600' },
  title: { fontSize: 18, fontWeight: '700', letterSpacing: -0.3 },
  orb: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clipBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  clipThumb: { width: 36, height: 36, borderRadius: 9 },
  clipThumbIcon: {
    width: 36,
    height: 36,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clipText: { flex: 1, minWidth: 0 },
  clipTitle: { fontSize: 12.5, fontWeight: '600' },
  clipSub: { fontSize: 11.5, marginTop: 1 },
  clipCount: {
    borderRadius: 99,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  clipCountText: { fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 42,
    paddingHorizontal: 12,
    borderRadius: 13,
    borderWidth: 1,
    gap: 8,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 15, paddingVertical: 0 },
  clearBtn: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    paddingHorizontal: 2,
  },
  listHeading: { paddingTop: 2, paddingBottom: 6 },
  recentsRow: { flexDirection: 'row', gap: 8 },
  recentItem: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 4 },
  recentAvatarWrap: { position: 'relative' },
  recentCheck: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentName: { fontSize: 11.5, fontWeight: '500', maxWidth: '100%' },
  rowCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: { paddingBottom: 8 },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 6,
    paddingVertical: 8,
    borderRadius: 14,
  },
  personText: { flex: 1, minWidth: 0 },
  personName: { fontSize: 15, fontWeight: '600' },
  personSub: { fontSize: 12.5, marginTop: 1 },
  personChev: { opacity: 0.55 },
  empty: { textAlign: 'center', marginTop: 28, fontSize: 13.5 },
  toChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  toLabel: { fontSize: 11, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase' },
  toAvatars: { flexDirection: 'row', alignItems: 'center' },
  toAvatarOverlap: { marginLeft: -12, borderRadius: 21, borderWidth: 2 },
  toInfo: { flex: 1, minWidth: 0 },
  toName: { fontSize: 14, fontWeight: '600' },
  toHandle: { fontSize: 12, marginTop: 1 },
  toChange: { fontSize: 12, fontWeight: '600', paddingRight: 2 },
  mediaScroll: { flexGrow: 0, maxHeight: 130 },
  mediaRow: { gap: 10, paddingTop: 6, paddingRight: 8, paddingBottom: 2, alignItems: 'center' },
  mediaItem: { position: 'relative' },
  photoCard: { width: 116, height: 116, borderRadius: 16, overflow: 'hidden' },
  photoImage: { width: 116, height: 116 },
  photoTag: {
    position: 'absolute',
    left: 7,
    bottom: 7,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 99,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  photoTagText: {
    color: '#fff',
    fontSize: 10.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  docCard: {
    width: 176,
    height: 116,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    justifyContent: 'space-between',
  },
  docIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docName: { fontSize: 12.5, fontWeight: '600' },
  docMeta: { fontSize: 11.5, marginTop: 2, fontVariant: ['tabular-nums'] },
  removeBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  undoChip: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: StyleSheet.hairlineWidth,
  },
  undoText: { fontSize: 12 },
  composer: {
    flex: 1,
    minHeight: 82,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 9,
  },
  composerInput: {
    flex: 1,
    fontSize: 14.5,
    lineHeight: 20,
    textAlignVertical: 'top',
    paddingVertical: 0,
  },
  composerFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 6,
  },
  footHint: { flex: 1, fontSize: 11.5, fontWeight: '500' },
  charCount: { fontSize: 11.5, fontVariant: ['tabular-nums'] },
  sendButton: { width: '100%', height: 48, borderRadius: 14 },
});
