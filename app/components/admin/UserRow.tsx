import { liveLabel } from './Live';
import Avatar from '@/components/chat/Avatar';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import {
  formatAgo,
  platformName,
  signupLabel,
  type AdminUserSummary,
  type LivePerson,
} from '@/lib/admin';
import { LIST_PRESS_DELAY, ROW_PRESS_SCALE } from '@/lib/motion';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

/** A small label after a name: "Suspended", "Owner". */
export const Pill = ({
  label,
  tone = 'muted',
}: {
  label: string;
  tone?: 'muted' | 'primary' | 'destructive';
}) => {
  const { colors } = useTheme();
  const tint =
    tone === 'destructive'
      ? colors.destructive
      : tone === 'primary'
        ? colors.primary
        : colors.mutedForeground;
  return (
    <View
      style={[styles.pill, { backgroundColor: tone === 'muted' ? colors.raised : `${tint}1F` }]}
    >
      <Text style={[styles.pillText, { color: tint }]}>{label}</Text>
    </View>
  );
};

export const UserRow = memo(function UserRow({
  user,
  onPress,
  joined,
  online,
}: {
  joined?: boolean;
  online?: LivePerson;
  user: AdminUserSummary;
  onPress: (user: AdminUserSummary) => void;
}) {
  const { colors } = useTheme();
  const second = `@${user.username}`;

  const activity = online
    ? liveLabel(online)
    : user.lastActiveAt
      ? `Active ${formatAgo(user.lastActiveAt)} · ${platformName(user.lastActivePlatform)}`
      : 'No activity recorded';
  const signup =
    user.signupMethod || user.signupPlatform ? `Joined · ${signupLabel(user)}` : signupLabel(user);

  return (
    <PressableScale
      onPress={() => onPress(user)}
      scaleTo={ROW_PRESS_SCALE}
      unstable_pressDelay={LIST_PRESS_DELAY}
      accessibilityRole='button'
      accessibilityLabel={`${user.name}, @${user.username}${user.suspended ? ', suspended' : ''}, ${signup}, ${activity}`}
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.hairline }]}
    >
      <Avatar
        isOnline={!!online}
        name={user.name}
        profilepic={user.profilepic ?? undefined}
        size='sm'
      />
      <View style={styles.text}>
        <View style={styles.nameLine}>
          <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
            {user.name}
          </Text>
          {user.role === 'owner' ? <Pill label='Owner' tone='primary' /> : null}
          {user.suspended ? <Pill label='Suspended' tone='destructive' /> : null}
          {!user.verified ? <Pill label='Unverified' /> : null}
        </View>
        <Text style={[styles.detail, { color: colors.mutedForeground }]} numberOfLines={2}>
          {second} · {joined ? signup : activity}
        </Text>
      </View>
      <Text style={{ color: colors.mutedForeground, fontSize: 20 }}>›</Text>
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    marginTop: 6,
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  text: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },

  name: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  detail: { fontSize: 12.5, marginTop: 1 },
  pill: { paddingHorizontal: 8, height: 20, borderRadius: 10, justifyContent: 'center' },
  pillText: { fontSize: 11, fontWeight: '600' },
});
