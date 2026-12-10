import ConversationActionsSheet from '@/components/chat/ConversationActionsSheet';
import ConversationRow from '@/components/chat/ConversationRow';
import { DECK_CLEARANCE } from '@/components/music/UnifiedBottomDeck';
import { StackHeader } from '@/components/ui/AppHeader';
import { useTheme } from '@/context/ThemeContext';
import { useChatDraftStore } from '@/stores/chatDraftStore';
import { isListed, useChatStore, type Conversation } from '@/stores/chatStore';
import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

/**
 * Chats you archived, out of the way of the rest. A message from the other person brings one
 * back to Messages, unless it's muted. Hold one to unarchive it.
 */
export default function ArchivedScreen() {
  const { colors } = useTheme();
  const meId = useChatStore((s) => s.meId);
  const all = useChatStore((s) => s.conversations);
  const presence = useChatStore((s) => s.presence);
  const typing = useChatStore((s) => s.typing);
  const drafts = useChatDraftStore((s) => s.drafts);
  const archived = useMemo(() => all.filter((c) => c.archived && isListed(c)), [all]);

  const [held, setHeld] = useState<Conversation | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const hold = useCallback((conversation: Conversation) => {
    setHeld(conversation);
    setSheetOpen(true);
  }, []);
  const heldNow = held ? (all.find((c) => c.id === held.id) ?? held) : null;

  const renderItem = useCallback(
    ({ item }: { item: Conversation }) => (
      <ConversationRow
        conversation={item}
        meId={meId}
        isOnline={!item.blocked && Boolean(presence[item.peer.userid]?.online)}
        isTyping={Boolean(typing[item.id])}
        draft={drafts[item.id]}
        highlighted={sheetOpen && held?.id === item.id}
        onLongPress={hold}
      />
    ),
    [meId, presence, typing, drafts, hold, sheetOpen, held]
  );

  return (
    <SafeAreaView
      edges={['left', 'right']}
      style={[styles.root, { backgroundColor: colors.background }]}
    >
      <StackHeader title='Archived' />
      <FlatList
        data={archived}
        keyExtractor={(c) => `conversation-${c.id}`}
        renderItem={renderItem}
        contentContainerStyle={{ paddingTop: 4, paddingBottom: DECK_CLEARANCE }}
        ListHeaderComponent={
          archived.length ? (
            <Text style={[styles.note, { color: colors.mutedForeground }]}>
              New messages bring a chat back, unless it's muted.
            </Text>
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name='archive-outline' size={28} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No archived chats</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Hold a chat in Messages and tap Archive to keep it here.
            </Text>
          </View>
        }
      />
      <ConversationActionsSheet
        isVisible={sheetOpen}
        conversation={heldNow}
        onClose={() => setSheetOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  note: { fontSize: 13, textAlign: 'center', paddingHorizontal: 32, paddingVertical: 8 },
  empty: { alignItems: 'center', gap: 8, paddingTop: 80, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  emptyText: { fontSize: 14, textAlign: 'center' },
});
