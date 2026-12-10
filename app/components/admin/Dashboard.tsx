import PressableScale from '@/components/ui/PressableScale';
import { BUTTON_PRESS_SCALE } from '@/lib/motion';
import { useTheme } from '@/context/ThemeContext';
import type { DayCount } from '@/lib/admin';
import { fonts } from '@/theme/typography';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

/** One number with what it counts, two to a row. */
export const StatTile = memo(function StatTile({
  label,
  value,
  detail,
  onPress,
}: {
  label: string;
  value: number | string;
  detail?: string;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  const Container = onPress ? PressableScale : View;
  return (
    <Container
      style={[styles.tile, { backgroundColor: colors.card }]}
      accessible
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${label}: ${value}${detail ? `, ${detail}` : ''}`}
      {...(onPress ? { onPress, scaleTo: BUTTON_PRESS_SCALE } : {})}
    >
      <Text style={[styles.tileLabel, { color: colors.mutedForeground }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.tileValue, { color: colors.foreground }]} numberOfLines={1}>
        {typeof value === 'number' ? value.toLocaleString() : value}
      </Text>
      {detail ? (
        <Text style={[styles.tileDetail, { color: colors.mutedForeground }]} numberOfLines={2}>
          {detail}
        </Text>
      ) : null}
    </Container>
  );
});

export const StatGrid = ({ children }: { children: React.ReactNode }) => (
  <View style={styles.grid}>{children}</View>
);

export function DashboardHeading({ children }: { children: string }) {
  const { colors } = useTheme();
  return (
    <Text accessibilityRole='header' style={[styles.heading, { color: colors.mutedForeground }]}>
      {children}
    </Text>
  );
}

const BAR_AREA = 72;

/** A count per day as bars, oldest on the left, with the total and the last day's count. */
export const DayBars = memo(function DayBars({
  title,
  days,
  showTotal = true,
}: {
  title: string;
  days: DayCount[];
  showTotal?: boolean;
}) {
  const { colors } = useTheme();
  const max = Math.max(1, ...days.map((d) => d.count));
  const total = days.reduce((sum, d) => sum + d.count, 0);
  const label = (day: string) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });

  return (
    <View
      style={[styles.chart, { backgroundColor: colors.card }]}
      accessible
      accessibilityLabel={
        showTotal
          ? `${title}: ${total} over ${days.length} days`
          : `${title}: ${days.at(-1)?.count ?? 0} today`
      }
    >
      <View style={styles.chartHead}>
        <Text style={[styles.chartTitle, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.chartTotal, { color: colors.mutedForeground }]}>
          {showTotal ? `${total.toLocaleString()} in ${days.length} days` : `${days.length} days`}
        </Text>
      </View>
      <View style={[styles.bars, days.length > 14 && styles.denseBars]}>
        {days.map((d) => (
          <View key={d.day} style={styles.barSlot}>
            <View
              style={[
                styles.bar,
                {
                  height: d.count ? Math.max(4, (d.count / max) * BAR_AREA) : 2,
                  backgroundColor: d.count ? colors.primary : colors.hairline,
                },
              ]}
            />
          </View>
        ))}
      </View>
      {days.length > 0 ? (
        <View style={styles.axis}>
          <Text style={[styles.axisText, { color: colors.mutedForeground }]}>
            {label(days[0]!.day)}
          </Text>
          <Text style={[styles.axisText, { color: colors.mutedForeground }]}>
            Today · {days[days.length - 1]!.count}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  heading: { fontSize: 13, fontWeight: '600', paddingHorizontal: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16 },
  tile: { flexBasis: '47%', flexGrow: 1, borderRadius: 18, padding: 14, gap: 2 },
  tileLabel: { fontSize: 12.5, fontWeight: '500' },
  tileValue: {
    fontFamily: fonts.display,
    fontSize: 26,
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  tileDetail: { fontSize: 12 },
  chart: { marginHorizontal: 16, borderRadius: 18, padding: 14, gap: 12 },
  chartHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  chartTitle: { fontSize: 15, fontWeight: '600' },
  chartTotal: { fontSize: 12.5, fontVariant: ['tabular-nums'] },
  bars: { flexDirection: 'row', alignItems: 'flex-end', height: BAR_AREA, gap: 4 },
  denseBars: { gap: 2 },
  barSlot: { flex: 1, justifyContent: 'flex-end', height: '100%' },
  bar: { borderRadius: 3 },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  axisText: { fontSize: 11.5, fontVariant: ['tabular-nums'] },
});
