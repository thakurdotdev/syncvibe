import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PressableScale from '@/components/ui/PressableScale';
import { BUTTON_PRESS_SCALE, ROW_PRESS_SCALE } from '@/lib/motion';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@/context/ThemeContext';
import { formatLastSeen } from '@/utils/formatLastSeen';
import Avatar from './Avatar';

interface MessageHeaderProps {
  onBack: () => void;
  /** Opens the chat's info: who it is, its settings and what's been shared in it. */
  onOpenProfile?: () => void;
  /** Searches this chat's messages. */
  onSearch?: () => void;
  /** Starts a room with them, or invites them to yours. */
  onListenTogether?: () => void;
  user:
    | {
        name?: string;
        profilepic?: string | null;
        userid?: string | number;
      }
    | undefined;
  isOnline: boolean;
  isTyping: boolean | undefined;
  lastSeenAt?: string | null;
  /** What they're playing now, if they share it: shown in place of "Online". */
  listening?: string | null;
}

const MessageHeader: React.FC<MessageHeaderProps> = ({
  onBack,
  onOpenProfile,
  onSearch,
  onListenTogether,
  user,
  isOnline,
  isTyping,
  lastSeenAt,
  listening,
}) => {
  const { colors } = useTheme();
  const presenceLabel = isOnline ? 'Online' : formatLastSeen(lastSeenAt);

  return (
    <View style={[styles.header, { borderBottomColor: colors.border }]}>
      <PressableScale
        onPress={onBack}
        scaleTo={BUTTON_PRESS_SCALE}
        accessibilityRole='button'
        accessibilityLabel='Go back'
        style={styles.backButton}
      >
        <Ionicons name='chevron-back' size={24} color={colors.foreground} />
      </PressableScale>

      <PressableScale
        onPress={onOpenProfile}
        disabled={!onOpenProfile}
        scaleTo={ROW_PRESS_SCALE}
        accessibilityRole='button'
        accessibilityLabel={`${user?.name ?? 'Chat'}, open chat info`}
        style={styles.who}
      >
        <Avatar
          name={user?.name}
          profilepic={user?.profilepic ?? undefined}
          size='sm'
          isOnline={isOnline}
        />

        <View style={styles.textContainer}>
          <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
            {user?.name}
          </Text>
          {isTyping ? (
            <Text style={[styles.status, { color: colors.foreground }]}>typing…</Text>
          ) : listening ? (
            <View style={styles.listening}>
              <Ionicons name='headset' size={12} color={colors.mutedForeground} />
              <Text
                style={[styles.status, styles.listeningText, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                {listening}
              </Text>
            </View>
          ) : presenceLabel ? (
            <Text numberOfLines={1} style={[styles.status, { color: colors.mutedForeground }]}>
              {presenceLabel}
            </Text>
          ) : null}
        </View>
      </PressableScale>

      {onListenTogether ? (
        <PressableScale
          onPress={onListenTogether}
          scaleTo={BUTTON_PRESS_SCALE}
          accessibilityRole='button'
          accessibilityLabel={`Listen together with ${user?.name ?? 'them'}`}
          style={styles.backButton}
        >
          <Ionicons name='headset-outline' size={22} color={colors.foreground} />
        </PressableScale>
      ) : null}
      {onSearch ? (
        <PressableScale
          onPress={onSearch}
          scaleTo={BUTTON_PRESS_SCALE}
          accessibilityRole='button'
          accessibilityLabel='Search in this chat'
          style={styles.backButton}
        >
          <Ionicons name='search' size={21} color={colors.foreground} />
        </PressableScale>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    height: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', height: '100%' },
  textContainer: {
    marginLeft: 8,
    flex: 1,
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
  },
  status: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 1,
  },
  listening: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  listeningText: { flexShrink: 1 },
});

export default React.memo(MessageHeader);
