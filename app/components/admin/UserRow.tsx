import Avatar from '@/components/chat/Avatar';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { formatAgo, type AdminUserSummary } from '@/lib/admin';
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
}: {
  user: AdminUserSummary;
  onPress: (user: AdminUserSummary) => void;
}) {
  const { colors } = useTheme();
  const second = [`@${user.username}`, user.email].filter(Boolean).join(' · ');

  return (
    <PressableScale
      onPress={() => onPress(user)}
      scaleTo={ROW_PRESS_SCALE}
      unstable_pressDelay={LIST_PRESS_DELAY}
      accessibilityRole='button'
      accessibilityLabel={`${user.name}, @${user.username}${user.suspended ? ', suspended' : ''}`}
      style={styles.row}
    >
      <Avatar name={user.name} profilepic={user.profilepic ?? undefined} size='sm' />
      <View style={styles.text}>
        <View style={styles.nameLine}>
          <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
            {user.name}
          </Text>
          {user.role === 'owner' ? <Pill label='Owner' tone='primary' /> : null}
          {user.suspended ? <Pill label='Suspended' tone='destructive' /> : null}
          {!user.verified ? <Pill label='Unverified' /> : null}
        </View>
        <Text style={[styles.detail, { color: colors.mutedForeground }]} numberOfLines={1}>
          {second}
        </Text>
      </View>
      <Text style={[styles.when, { color: colors.mutedForeground }]}>
        {formatAgo(user.lastLogin ?? user.createdAt)}
      </Text>
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  text: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontSize: 15.5, fontWeight: '500', flexShrink: 1 },
  detail: { fontSize: 12.5, marginTop: 1 },
  when: { fontSize: 12, fontVariant: ['tabular-nums'] },
  pill: { paddingHorizontal: 8, height: 20, borderRadius: 10, justifyContent: 'center' },
  pillText: { fontSize: 11, fontWeight: '600' },
});
