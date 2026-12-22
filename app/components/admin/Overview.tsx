import { useTheme } from '@/context/ThemeContext';
import type { DayCount } from '@/lib/admin';
import { fonts } from '@/theme/typography';
import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

type Metric = { label: string; value: number | string; detail?: string; onPress?: () => void };

export function MetricGrid({ metrics }: { metrics: Metric[] }) {
  const { colors } = useTheme();
  const border = { borderColor: colors.hairline };

  return (
    <View style={[styles.metricGrid, { backgroundColor: colors.card }]}>
      {metrics.map(({ label, value, detail, onPress }, index) => (
        <Pressable
          disabled={!onPress}
          onPress={onPress}
          accessibilityRole={onPress ? 'button' : undefined}
          key={label}
          style={[
            styles.metric,
            border,
            index % 2 === 1 && styles.metricRight,
            index >= 2 && styles.metricLower,
          ]}
        >
          <Text style={[styles.caption, { color: colors.mutedForeground }]}>
            {label} {onPress && <Feather name='chevron-right' size={12} />}
          </Text>
          <Text style={[styles.metricValue, { color: colors.foreground }]}>
            {value.toLocaleString()}
          </Text>
          {detail && (
            <Text style={[styles.caption, { color: colors.mutedForeground }]}>{detail}</Text>
          )}
        </Pressable>
      ))}
    </View>
  );
}

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' });

export function ListenerChart({
  days,
  unit = 'listeners',
}: {
  days: DayCount[];
  unit?: 'listeners' | 'messages' | 'plays' | 'sign-ups';
}) {
  const { colors } = useTheme();
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const selected = days.find((day) => day.day === selectedDay) ?? days.at(-1);
  const isToday = selected === days.at(-1);
  const total = selected?.count;
  const max = Math.max(1, ...days.map(({ count }) => count));
  const showWeekdays = days.length <= 7;

  return (
    <View style={[styles.chart, { backgroundColor: colors.card }]}>
      <View style={styles.line}>
        <Text accessibilityRole='header' style={[styles.title, { color: colors.foreground }]}>
          {`Daily ${unit}`}
        </Text>
        <Text style={[styles.caption, { color: colors.mutedForeground }]}>UTC</Text>
      </View>
      <Text style={[styles.heroValue, { color: colors.foreground }]}>
        {total?.toLocaleString() ?? '—'}
      </Text>
      {selected && (
        <Text style={[styles.caption, { color: colors.mutedForeground }]}>
          {isToday
            ? 'Today'
            : new Date(`${selected.day}T00:00:00Z`).toLocaleDateString(undefined, {
                day: 'numeric',
                month: 'short',
                timeZone: 'UTC',
              })}
        </Text>
      )}
      <View style={styles.bars}>
        {days.map((day) => {
          const active = day.day === selected?.day;
          return (
            <Pressable
              key={day.day}
              onPress={() => setSelectedDay(day.day)}
              accessibilityRole='button'
              accessibilityLabel={`${day.day}, ${day.count} ${unit}`}
              accessibilityState={{ selected: active }}
              style={styles.barTarget}
            >
              <View
                style={[
                  styles.bar,
                  {
                    height: Math.max(2, (58 * day.count) / max),
                    backgroundColor: active ? colors.foreground : colors.mutedForeground,
                  },
                  !active && styles.inactiveBar,
                ]}
              />
              {showWeekdays && (
                <Text
                  numberOfLines={1}
                  style={[styles.dayLabel, { color: colors.mutedForeground }]}
                >
                  {dayLabel(day.day)}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
      {!showWeekdays && (
        <Text style={[styles.caption, { color: colors.mutedForeground }]}>
          Last {days.length} days
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { marginHorizontal: 16, padding: 16, borderRadius: 18 },
  line: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 15, fontWeight: '600' },
  caption: { fontSize: 12 },
  heroValue: {
    fontFamily: fonts.display,
    fontSize: 42,
    lineHeight: 48,
    fontVariant: ['tabular-nums'],
    marginTop: 4,
  },
  bars: { flexDirection: 'row', gap: 4, marginTop: 8 },
  barTarget: {
    flex: 1,
    height: 78,
    justifyContent: 'flex-end',
    alignItems: 'center',
    minWidth: 0,
    gap: 4,
  },
  bar: { width: '100%', maxWidth: 24, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  inactiveBar: { opacity: 0.64 },
  dayLabel: { fontSize: 10 },

  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: 16,
    paddingHorizontal: 14,
    borderRadius: 16,
  },
  metric: { width: '50%', gap: 2, paddingVertical: 14, paddingRight: 8 },
  metricRight: { paddingLeft: 13, borderLeftWidth: StyleSheet.hairlineWidth },
  metricLower: { borderTopWidth: StyleSheet.hairlineWidth },
  metricValue: { fontFamily: fonts.display, fontSize: 28, fontVariant: ['tabular-nums'] },
});
