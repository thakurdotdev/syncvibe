import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { DECK_CLEARANCE } from '@/components/music/UnifiedBottomDeck';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { TabLoading } from '@/components/ui/TabLoading';
import { TabSafeAreaView } from '@/components/ui/TabSafeAreaView';
import useApi from '@/utils/hooks/useApi';
import { useUser } from '@/context/UserContext';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import ChatListItem from '@/components/chat/ChatListItem';
import { TabHeader, useTopBarScroll } from '@/components/ui/AppHeader';
import Animated from 'react-native-reanimated';
import { loadThread, openConversationWith, refreshConversations } from '@/lib/chat';
import { traceMark } from '@/lib/perfTrace';
import { openConversation } from '@/lib/chatScreen';
import { useChatDraftStore } from '@/stores/chatDraftStore';
import { previewOf, useChatStore, type Conversation } from '@/stores/chatStore';

interface SearchUser {
  userid: number;
  name: string;
  profilepic?: string;
}

const SEARCH_DELAY_MS = 400;
const SKELETON_ROWS = 6;
/** Same box as a ChatListItem (52pt avatar, 12pt padding), so rows land where these were. */
const ROW_AVATAR = 52;

/** Still stand-ins for conversations while the list loads. */
const ConversationSkeleton = ({ color }: { color: string }) => (
  <View accessibilityLabel='Loading conversations'>
    {Array.from({ length: SKELETON_ROWS }, (_, i) => (
      <View key={i} style={styles.skeletonRow}>
        <View style={[styles.skeletonAvatar, { backgroundColor: color }]} />
        <View style={styles.skeletonLines}>
          <View style={[styles.skeletonLine, { width: '46%', backgroundColor: color }]} />
          <View style={[styles.skeletonLine, { width: '72%', backgroundColor: color }]} />
        </View>
      </View>
    ))}
  </View>
);

/**
 * One conversation in the list. Memoised with its own tap handlers, so a draft, a typing dot or a
 * new message elsewhere redraws only the rows it changes, not the whole list on coming back.
 */
const ConversationRow = memo(function ConversationRow({
  conversation,
  meId,
  isOnline,
  isTyping,
  draft,
}: {
  conversation: Conversation;
  meId: number | null;
  isOnline: boolean;
  isTyping: boolean;
  draft?: string;
}) {
  const { id } = conversation;
  const open = useCallback(() => openConversation(id), [id]);
  // Starts loading the messages while the finger is still down.
  const preload = useCallback(() => void loadThread(id), [id]);
  return (
    <ChatListItem
      user={conversation.peer}
      lastMessage={previewOf(conversation.lastMessage, meId)}
      updatedAt={conversation.lastMessageAt ?? undefined}
      isOnline={isOnline}
      isTyping={isTyping}
      unreadCount={conversation.unreadCount}
      muted={conversation.muted}
      draft={draft}
      onPress={open}
      onPressIn={preload}
    />
  );
});

const ChatListScreen: React.FC = () => {
  const { user } = useUser();
  const api = useApi();
  const { colors } = useTheme();

  traceMark('list-render');
  useFocusEffect(
    useCallback(() => {
      traceMark('list-focus');
      requestAnimationFrame(() => traceMark('list-frame'));
    }, [])
  );
  const meId = useChatStore((s) => s.meId);
  const conversations = useChatStore((s) => s.conversations);
  const loaded = useChatStore((s) => s.conversationsLoaded);
  const presence = useChatStore((s) => s.presence);
  const typing = useChatStore((s) => s.typing);
  const drafts = useChatDraftStore((s) => s.drafts);
  const { scrollY, onScroll, listRef, scrollToTop } = useTopBarScroll<FlatList<Conversation>>();

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const inputRef = useRef<TextInput>(null);
  const term = searchQuery.trim();

  const changeQuery = useCallback((value: string) => {
    setSearchQuery(value);
    setSearching(Boolean(value.trim()));
  }, []);

  useEffect(() => {
    if (!term) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const response = await api.get('/api/user/search', { params: { name: term } });
        if (!cancelled) setSearchResults(response.data.users || []);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, api]);

  const startWith = useCallback(
    async (person: SearchUser) => {
      try {
        const conversation = await openConversationWith(person.userid);
        changeQuery('');
        Keyboard.dismiss();
        openConversation(conversation.id);
      } catch {
        toast(`Couldn't open a chat with ${person.name}`, { type: 'error' });
      }
    },
    [changeQuery]
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await refreshConversations();
    setRefreshing(false);
  }, []);

  const renderConversation = useCallback(
    ({ item }: { item: Conversation }) => (
      <ConversationRow
        conversation={item}
        meId={meId}
        isOnline={Boolean(presence[item.peer.userid])}
        isTyping={Boolean(typing[item.id])}
        draft={drafts[item.id]}
      />
    ),
    [meId, presence, typing, drafts]
  );

  const renderPerson = useCallback(
    ({ item }: { item: SearchUser }) => (
      <ChatListItem user={item} isSearchResult onPress={() => startWith(item)} />
    ),
    [startWith]
  );

  // Kept apart, and the list's own one memoised: a new element on every keystroke would redraw
  // the conversation list while it waits hidden under the search results.
  const conversationsEmpty = useMemo(
    () =>
      loaded ? (
        <View style={styles.emptyContainer}>
          <Ionicons name='chatbubble-ellipses-outline' size={48} color={colors.mutedForeground} />
          <Text style={[styles.emptyTitle, { color: colors.mutedForeground }]}>
            No conversations yet
          </Text>
          <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>
            Search for someone to start messaging
          </Text>
        </View>
      ) : (
        <ConversationSkeleton color={colors.muted} />
      ),
    [loaded, colors.mutedForeground, colors.muted]
  );

  const searchEmpty = (
    <View style={styles.emptyContainer}>
      {searching ? (
        <ActivityIndicator size='small' color={colors.primary} />
      ) : (
        <>
          <Ionicons name='chatbubble-ellipses-outline' size={48} color={colors.mutedForeground} />
          <Text style={[styles.emptyTitle, { color: colors.mutedForeground }]}>No one found</Text>
          <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>
            Try a different name
          </Text>
        </>
      )}
    </View>
  );

  if (!user) {
    // Signed out only for a moment: the auth gate sends you to sign in.
    return <TabLoading title='Messages' />;
  }

  return (
    <View style={styles.container}>
      <TabSafeAreaView style={styles.container} edges={['top']}>
        <TabHeader
          title='Messages'
          scrollY={term ? undefined : scrollY}
          onTitlePress={scrollToTop}
          action={{
            icon: 'star-outline',
            label: 'Starred messages',
            onPress: () => router.push('/starred'),
          }}
          search={{
            value: searchQuery,
            onChangeText: changeQuery,
            placeholder: 'Search people',
            inputRef,
          }}
        />

        {term ? (
          <FlatList
            data={searching ? [] : searchResults}
            keyExtractor={(item) => `person-${item.userid}`}
            renderItem={renderPerson}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps='handled'
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={searchEmpty}
          />
        ) : null}
        {/* Hidden, not unmounted, while searching: building it again on Cancel made the header's
            animation stutter, and it keeps its scroll position. */}
        <Animated.FlatList
          ref={listRef}
          style={term ? styles.hidden : undefined}
          onScroll={onScroll}
          scrollEventThrottle={16}
          data={conversations}
          keyExtractor={(item) => `conversation-${item.id}`}
          renderItem={renderConversation}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          ListEmptyComponent={conversationsEmpty}
          initialNumToRender={12}
          windowSize={10}
        />
      </TabSafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  hidden: { display: 'none' },
  listContent: { paddingBottom: DECK_CLEARANCE, paddingTop: 4 },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60 },
  emptyTitle: { fontSize: 16, fontWeight: '600', marginTop: 16 },
  emptySubtitle: { fontSize: 13, marginTop: 8, textAlign: 'center', maxWidth: '80%' },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  skeletonAvatar: { width: ROW_AVATAR, height: ROW_AVATAR, borderRadius: ROW_AVATAR / 2 },
  skeletonLines: { flex: 1, marginLeft: 14, gap: 8 },
  skeletonLine: { height: 12, borderRadius: 6 },
});

export default ChatListScreen;
