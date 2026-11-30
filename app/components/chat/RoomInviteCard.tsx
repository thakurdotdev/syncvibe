import PressableScale from '@/components/ui/PressableScale';
import { useChat } from '@/context/SocketContext';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import { useUser } from '@/context/UserContext';
import { BUTTON_PRESS_SCALE, LIST_PRESS_DELAY, ROW_PRESS_SCALE } from '@/lib/motion';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import type { ChatMessage } from '@/stores/chatStore';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

const LONG_PRESS_MS = 300;
const CARD_WIDTH = 248;

const openRoom = () => router.navigate('/(tabs)/group-music');

/**
 * An invite to listen together, in the chat between the two people. The person invited joins
 * from it; the one who invited opens the room. Once the room has ended it says so.
 */
const RoomInviteCard = ({
  message,
  isOwn,
  corners,
  onLongPress,
}: {
  message: ChatMessage;
  isOwn: boolean;
  corners: ViewStyle;
  onLongPress: (message: ChatMessage) => void;
}) => {
  const { colors } = useTheme();
  const { socket } = useChat();
  const { user } = useUser();
  const room = message.room!;
  const inIt = useGroupSessionStore((s) => s.currentGroup?.id === room.id);

  const fg = isOwn ? colors.primaryForeground : colors.foreground;
  const action = !room.live ? null : inIt ? 'Open' : isOwn ? null : 'Join';

  const press = () => {
    if (!room.live) {
      toast('This room has ended');
      return;
    }
    if (inIt) {
      openRoom();
      return;
    }
    if (isOwn) return;
    if (!socket?.connected || !user) {
      toast("You're offline. Try again in a moment.", { type: 'error' });
      return;
    }
    useGroupSessionStore.getState().joinGroup(socket, user, room.id);
    openRoom();
  };

  const status = !room.live
    ? 'This room has ended'
    : room.members === 1
      ? '1 listening now'
      : `${room.members} listening now`;

  return (
    <PressableScale
      onPress={press}
      onLongPress={() => onLongPress(message)}
      delayLongPress={LONG_PRESS_MS}
      scaleTo={ROW_PRESS_SCALE}
      unstable_pressDelay={LIST_PRESS_DELAY}
      accessibilityRole='button'
      accessibilityLabel={`${isOwn ? 'You invited them' : 'Invite'} to listen together in ${room.name}. ${status}${action ? `. Tap to ${action.toLowerCase()}` : ''}, hold for options`}
      style={[styles.card, corners, { backgroundColor: isOwn ? colors.primary : colors.raised }]}
    >
      <View style={styles.top}>
        <View style={[styles.icon, { backgroundColor: isOwn ? `${fg}26` : colors.background }]}>
          <Ionicons name='headset' size={20} color={fg} />
        </View>
        <View style={styles.text}>
          <Text style={[styles.label, { color: fg }]}>Listen together</Text>
          <Text style={[styles.name, { color: fg }]} numberOfLines={1}>
            {room.name}
          </Text>
          <View style={styles.statusRow}>
            {room.live ? <View style={[styles.liveDot, { backgroundColor: fg }]} /> : null}
            <Text style={[styles.status, { color: fg }]} numberOfLines={1}>
              {status}
            </Text>
          </View>
        </View>
      </View>
      {action ? (
        <PressableScale
          onPress={press}
          scaleTo={BUTTON_PRESS_SCALE}
          accessibilityRole='button'
          accessibilityLabel={`${action} ${room.name}`}
          style={[styles.button, { backgroundColor: fg }]}
        >
          <Text style={[styles.buttonText, { color: isOwn ? colors.primary : colors.background }]}>
            {action === 'Join' ? 'Join room' : 'Open room'}
          </Text>
        </PressableScale>
      ) : null}
    </PressableScale>
  );
};

const styles = StyleSheet.create({
  card: { width: CARD_WIDTH, padding: 10, borderRadius: 18, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  label: { fontSize: 11.5, fontWeight: '600', opacity: 0.75 },
  name: { fontSize: 15, fontWeight: '600', marginTop: 1 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  status: { fontSize: 12.5, opacity: 0.75 },
  button: { height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 14, fontWeight: '600' },
});

export default React.memo(RoomInviteCard);
