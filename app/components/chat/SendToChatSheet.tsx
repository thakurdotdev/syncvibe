import SwipeableModal, { SheetFlatList } from '@/components/SwipeableModal';
import { Button } from '@/components/ui/button';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { refreshConversations } from '@/lib/chat';
import { BUTTON_PRESS_SCALE, LIST_PRESS_DELAY, ROW_PRESS_SCALE } from '@/lib/motion';
import { useChatStore, type Conversation } from '@/stores/chatStore';
import Feather from '@expo/vector-icons/Feather';
import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Dimensions, StyleSheet, Text, TextInput, View } from 'react-native';
import Avatar from './Avatar';

interface SendToChatSheetProps {
  isVisible: boolean;
  onClose: () => void;
  /** "Send to…", "Forward to…" */
  title: string;
  /** What is being sent, under the title. */
  subtitle?: string;
  onPick?: (conversation: Conversation) => void;
  /** Enables multi-select with a sticky confirm button. */
  onPickMany?: (conversations: Conversation[]) => void;
  /** Verb on the confirm button when multi-select is active (e.g. "Send", "Forward"). */
  confirmLabel?: string;
  /** Left out of the list: the conversation a message is forwarded from. */
  excludeId?: number | null;
}

/** Picks one or more of your conversations, for a song or message(s) to go to. */
const SendToChatSheet: React.FC<SendToChatSheetProps> = ({
  isVisible,
  onClose,
  title,
  subtitle,
  onPick,
  onPickMany,
  confirmLabel = 'Send',
  excludeId,
}) => {
  const { colors } = useTheme();
  const conversations = useChatStore((s) => s.conversations);
  const loaded = useChatStore((s) => s.conversationsLoaded);
  const [query, setQuery] = useState('');
  const [pickedIds, setPickedIds] = useState<number[]>([]);
  const multi = Boolean(onPickMany);

  useEffect(() => {
    if (isVisible) void refreshConversations();
  }, [isVisible]);

  // Search and selection start fresh the next time it opens.
  const close = () => {
    setQuery('');
    setPickedIds([]);
    onClose();
  };
  const toggle = (conversation: Conversation) => {
    if (!multi) {
      setQuery('');
      onPick?.(conversation);
      return;
    }
    setPickedIds((prev) =>
      prev.includes(conversation.id)
        ? prev.filter((id) => id !== conversation.id)
        : [...prev, conversation.id]
    );
  };
  const confirm = () => {
    if (!onPickMany || pickedIds.length === 0) return;
    const chosen = pickedIds
      .map((id) => conversations.find((c) => c.id === id))
      .filter((c): c is Conversation => Boolean(c));
    setQuery('');
    setPickedIds([]);
    onPickMany(chosen);
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter(
      (c) =>
        c.id !== excludeId &&
        !c.blocked &&
        (!q || c.peer.name.toLowerCase().includes(q) || c.peer.username?.toLowerCase().includes(q))
    );
  }, [conversations, query, excludeId]);

  return (
    <SwipeableModal
      isVisible={isVisible}
      onClose={close}
      maxHeight={Dimensions.get('window').height * 0.72}
      style={{ height: Dimensions.get('window').height * 0.72 }}
    >
      <View style={styles.container}>
        <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}

        <View style={[styles.search, { backgroundColor: colors.raised }]}>
          <Feather name='search' size={15} color={colors.mutedForeground} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder='Search your chats'
            placeholderTextColor={colors.mutedForeground}
            autoCapitalize='none'
            autoCorrect={false}
            style={[styles.searchInput, { color: colors.foreground }]}
          />
          {query.length > 0 ? (
            <PressableScale
              scaleTo={BUTTON_PRESS_SCALE}
              onPress={() => setQuery('')}
              hitSlop={8}
              accessibilityRole='button'
              accessibilityLabel='Clear search'
              style={[styles.clearBtn, { backgroundColor: colors.mutedForeground }]}
            >
              <Ionicons name='close' size={12} color={colors.card} />
            </PressableScale>
          ) : null}
        </View>

        {!loaded && conversations.length === 0 ? (
          <ActivityIndicator style={styles.empty} color={colors.mutedForeground} />
        ) : (
          <SheetFlatList
            data={shown}
            keyExtractor={(c) => String(c.id)}
            keyboardShouldPersistTaps='handled'
            contentContainerStyle={styles.list}
            ListEmptyComponent={
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                {query.trim()
                  ? `No chats match "${query.trim()}"`
                  : 'Start a chat from the Messages tab first.'}
              </Text>
            }
            renderItem={({ item }) => {
              const checked = multi && pickedIds.includes(item.id);
              return (
                <PressableScale
                  onPress={() => toggle(item)}
                  scaleTo={ROW_PRESS_SCALE}
                  unstable_pressDelay={LIST_PRESS_DELAY}
                  accessibilityRole={multi ? 'checkbox' : 'button'}
                  accessibilityState={multi ? { checked } : undefined}
                  accessibilityLabel={`${title} ${item.peer.name}`}
                  style={[styles.row, checked ? { backgroundColor: colors.raised } : null]}
                >
                  <Avatar
                    name={item.peer.name}
                    profilepic={item.peer.profilepic ?? undefined}
                    size='sm'
                  />
                  <View style={styles.rowText}>
                    <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
                      {item.peer.name}
                    </Text>
                    {item.peer.username ? (
                      <Text
                        style={[styles.handle, { color: colors.mutedForeground }]}
                        numberOfLines={1}
                      >
                        @{item.peer.username}
                      </Text>
                    ) : null}
                  </View>
                  {multi ? (
                    <View
                      style={[
                        styles.check,
                        checked
                          ? { backgroundColor: colors.primary, borderColor: colors.primary }
                          : { borderColor: colors.border },
                      ]}
                    >
                      {checked ? (
                        <Ionicons name='checkmark' size={14} color={colors.primaryForeground} />
                      ) : null}
                    </View>
                  ) : (
                    <Feather name='send' size={17} color={colors.mutedForeground} />
                  )}
                </PressableScale>
              );
            }}
          />
        )}

        {multi && pickedIds.length > 0 ? (
          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            <Button
              style={styles.confirmBtn}
              title={
                pickedIds.length === 1
                  ? `${confirmLabel} to ${
                      conversations.find((c) => c.id === pickedIds[0])?.peer.name.split(' ')[0] ||
                      'chat'
                    }`
                  : `${confirmLabel} to ${pickedIds.length} chats`
              }
              icon={<Feather name='send' size={15} color={colors.primaryForeground} />}
              iconPosition='right'
              onPress={confirm}
            />
          </View>
        ) : null}
      </View>
    </SwipeableModal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: 8 },
  title: { fontSize: 17, fontWeight: '700', paddingHorizontal: 20 },
  subtitle: { fontSize: 13, marginTop: 2, paddingHorizontal: 20 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    borderRadius: 12,
    paddingHorizontal: 12,
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 6,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  clearBtn: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { paddingHorizontal: 8, paddingBottom: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
  },
  rowText: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '600' },
  handle: { fontSize: 13, marginTop: 1 },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  confirmBtn: { width: '100%', height: 46, borderRadius: 14 },
  empty: { marginTop: 40 },
  emptyText: { textAlign: 'center', fontSize: 14, marginTop: 40, paddingHorizontal: 24 },
});

export default SendToChatSheet;
