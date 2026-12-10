import PressableScale from '@/components/ui/PressableScale';
import { LIST_PRESS_DELAY, ROW_PRESS_SCALE } from '@/lib/motion';
import { Pin } from '@/components/ui/icons';
import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import { TimeAgo } from '@/utils/TimeAgo';
import type { MessageStatus } from '@/stores/chatStore';
import Avatar from './Avatar';
import { MessageReceipt } from './MessageReceipt';

interface ChatListItemProps {
  user: {
    userid: string | number;
    name: string;
    profilepic?: string | null;
  };
  lastMessage?: string;
  receipt?: MessageStatus;
  updatedAt?: string;
  isOnline?: boolean;
  isTyping?: boolean;
  unreadCount?: number;
  /** Muted: a bell with a line through it, and a quieter badge. */
  muted?: boolean;
  /** Pinned to the top of the list: a pin beside the time. */
  pinned?: boolean;
  /** Marked unread with nothing new in it: a dot where the count would be. */
  markedUnread?: boolean;
  /** Written in this chat and not sent: shown instead of the last message. */
  draft?: string;
  isSearchResult?: boolean;
  onPress: () => void;
  /** The moment a finger lands, before the tap is over: a head start on loading. */
  onPressIn?: () => void;
  /** Holding the row: what you can do with the conversation. */
  onLongPress?: () => void;
  /** Its options are open: the row stays lit, so it's clear which chat they're for. */
  highlighted?: boolean;
}

const LONG_PRESS_MS = 350;

const ChatListItem: React.FC<ChatListItemProps> = ({
  user,
  lastMessage,
  receipt,
  updatedAt,
  isOnline,
  isTyping,
  unreadCount = 0,
  muted = false,
  pinned = false,
  markedUnread = false,
  draft,
  isSearchResult,
  onPress,
  onPressIn,
  onLongPress,
  highlighted = false,
}) => {
  const { colors } = useTheme();

  return (
    <PressableScale
      onPress={onPress}
      onPressIn={onPressIn}
      onLongPress={onLongPress}
      delayLongPress={LONG_PRESS_MS}
      accessibilityHint={onLongPress ? 'Hold for options' : undefined}
      scaleTo={ROW_PRESS_SCALE}
      unstable_pressDelay={LIST_PRESS_DELAY}
      style={[styles.container, highlighted ? { backgroundColor: colors.raised } : null]}
    >
      <Avatar
        name={user.name}
        profilepic={user.profilepic ?? undefined}
        size='md'
        isOnline={isOnline}
      />

      <View style={styles.content}>
        <View style={styles.topRow}>
          <View style={styles.nameRow}>
            <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
              {user.name}
            </Text>
            {muted ? (
              <Ionicons
                name='notifications-off-outline'
                size={14}
                color={colors.mutedForeground}
                accessibilityLabel='Muted'
              />
            ) : null}
          </View>

          {!isSearchResult && updatedAt ? (
            <Text
              style={[
                styles.time,
                { color: unreadCount > 0 && !muted ? colors.primary : colors.mutedForeground },
              ]}
            >
              {TimeAgo(updatedAt)}
            </Text>
          ) : null}
        </View>

        <View style={styles.bottomRow}>
          {!isSearchResult && isTyping ? (
            <Text
              style={[styles.subtitle, { color: colors.primary, fontWeight: '500' }]}
              numberOfLines={1}
            >
              typing...
            </Text>
          ) : !isSearchResult && draft ? (
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
              <Text style={[styles.draftLabel, { color: colors.foreground }]}>Draft: </Text>
              {draft.replace(/\s+/g, ' ')}
            </Text>
          ) : (
            <>
              {!isSearchResult && receipt && (
                <View style={styles.receipt}>
                  <MessageReceipt status={receipt} />
                </View>
              )}
              <Text
                style={[
                  styles.subtitle,
                  { color: unreadCount > 0 ? colors.foreground : colors.mutedForeground },
                  unreadCount > 0 ? styles.unreadText : null,
                ]}
                numberOfLines={1}
              >
                {lastMessage || (isSearchResult ? 'Tap to start conversation' : 'No messages yet')}
              </Text>
            </>
          )}
          {pinned ? (
            <View style={styles.pin} accessibilityLabel='Pinned'>
              <Pin size={15} color={colors.mutedForeground} strokeWidth={2} />
            </View>
          ) : null}
          {unreadCount > 0 ? (
            <View
              style={[
                styles.badge,
                { backgroundColor: muted ? colors.mutedForeground : colors.primary },
              ]}
              accessibilityLabel={`${unreadCount} unread`}
            >
              <Text
                style={[
                  styles.badgeText,
                  { color: muted ? colors.background : colors.primaryForeground },
                ]}
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </Text>
            </View>
          ) : markedUnread ? (
            <View
              style={[
                styles.dot,
                { backgroundColor: muted ? colors.mutedForeground : colors.primary },
              ]}
              accessibilityLabel='Marked unread'
            />
          ) : null}
        </View>
      </View>
    </PressableScale>
  );
};

const styles = StyleSheet.create({
  draftLabel: { fontWeight: '600' },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  content: {
    flex: 1,
    marginLeft: 14,
    justifyContent: 'center',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 3,
  },
  nameRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginRight: 8,
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
    flexShrink: 1,
  },
  // Leaned like a pushpin stuck in the corner, as chat apps show it.
  pin: { marginLeft: 8, transform: [{ rotate: '45deg' }] },
  time: {
    fontSize: 12,
    fontWeight: '400',
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  receipt: { marginRight: 4 },
  subtitle: {
    fontSize: 14,
    lineHeight: 18,
    flex: 1,
  },
  unreadText: { fontWeight: '600' },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    marginLeft: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dot: { width: 12, height: 12, borderRadius: 6, marginLeft: 8 },
});

export default React.memo(ChatListItem);
