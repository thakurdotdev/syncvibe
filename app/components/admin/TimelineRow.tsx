import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { formatDay, formatTime, type FeatherIcon } from '@/lib/admin';
import { LIST_PRESS_DELAY, ROW_PRESS_SCALE } from '@/lib/motion';
import Feather from '@expo/vector-icons/Feather';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

/** True when `at` falls on a different day from the item above it, which gets a heading. */
export const startsDay = (items: { at: string }[], index: number) =>
  index === 0 ||
  new Date(items[index - 1]!.at).toDateString() !== new Date(items[index]!.at).toDateString();

/** One event in a list that goes back in time: an icon, what happened, and when. */
export const TimelineRow = memo(function TimelineRow({
  at,
  icon,
  title,
  detail,
  meta,
  tone,
  showDay,
  onPress,
}: {
  at: string;
  icon: FeatherIcon;
  title: string;
  detail?: string | null;
  /** A third line, e.g. who did it. */
  meta?: string | null;
  tone?: 'destructive';
  showDay: boolean;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  const tint = tone === 'destructive' ? colors.destructive : colors.mutedForeground;

  const surface = { backgroundColor: colors.card, borderColor: colors.hairline };
  const body = (
    <>
      <View style={[styles.badge, { backgroundColor: colors.raised }]}>
        <Feather name={icon} size={16} color={tint} />
      </View>
      <View style={styles.text}>
        <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={2}>
          {title}
        </Text>
        {detail ? (
          <Text style={[styles.detail, { color: colors.mutedForeground }]} numberOfLines={3}>
            {detail}
          </Text>
        ) : null}
        {meta ? (
          <Text style={[styles.detail, { color: colors.mutedForeground }]} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.time, { color: colors.mutedForeground }]}>{formatTime(at)}</Text>
    </>
  );

  return (
    <View>
      {showDay ? (
        <Text style={[styles.day, { color: colors.mutedForeground }]} accessibilityRole='header'>
          {formatDay(at)}
        </Text>
      ) : null}
      {onPress ? (
        <PressableScale
          onPress={onPress}
          scaleTo={ROW_PRESS_SCALE}
          unstable_pressDelay={LIST_PRESS_DELAY}
          accessibilityRole='button'
          style={[styles.row, surface]}
        >
          {body}
        </PressableScale>
      ) : (
        <View style={[styles.row, surface]}>{body}</View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  day: { fontSize: 13, fontWeight: '600', paddingHorizontal: 20, paddingTop: 18, paddingBottom: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    marginHorizontal: 16,
    padding: 14,
    borderRadius: 16,
    marginTop: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  badge: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0, gap: 1, paddingTop: 1 },
  title: { fontSize: 15, fontWeight: '600' },
  detail: { fontSize: 13, lineHeight: 17 },
  time: { fontSize: 12, fontVariant: ['tabular-nums'], paddingTop: 2 },
});
