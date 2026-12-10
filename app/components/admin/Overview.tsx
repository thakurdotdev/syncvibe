import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import type { AdminDashboard, DayCount } from '@/lib/admin';
import { fonts } from '@/theme/typography';
import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

type Metric = { label: string; value: number | string; detail?: string };

export function MetricGrid({ metrics }: { metrics: Metric[] }) {
  const { colors } = useTheme();
  const border = { borderColor: colors.hairline };

  return (
    <View style={[styles.metricGrid, { backgroundColor: colors.card }]}>
      {metrics.map(({ label, value, detail }, index) => (
        <View
          key={label}
          style={[
            styles.metric,
            border,
            index % 2 === 1 && styles.metricRight,
            index >= 2 && styles.metricLower,
          ]}
        >
          <Text style={[styles.caption, { color: colors.mutedForeground }]}>{label}</Text>
          <Text style={[styles.metricValue, { color: colors.foreground }]}>
            {value.toLocaleString()}
          </Text>
          {detail && (
            <Text style={[styles.caption, { color: colors.mutedForeground }]}>{detail}</Text>
          )}
        </View>
      ))}
    </View>
  );
}

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' });

export function ListenerChart({
  days,
  overview,
}: {
  days: DayCount[];
  overview?: { listenersToday: number; playsToday: number };
}) {
  const { colors } = useTheme();
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const selected = days.find((day) => day.day === selectedDay) ?? days.at(-1);
  const isToday = selected === days.at(-1);
  const total = overview && isToday ? overview.listenersToday : selected?.count;
  const max = Math.max(1, ...days.map(({ count }) => count));
  const showWeekdays = days.length <= 7;

  return (
    <View style={[styles.chart, { backgroundColor: colors.card }]}>
      <View style={styles.line}>
        <Text accessibilityRole='header' style={[styles.title, { color: colors.foreground }]}>
          {overview && isToday ? 'Listeners today' : 'Daily listeners'}
        </Text>
        <Text style={[styles.caption, { color: colors.mutedForeground }]}>UTC</Text>
      </View>
      <Text style={[styles.heroValue, { color: colors.foreground }]}>
        {total?.toLocaleString() ?? '—'}
      </Text>
      {selected && (
        <Text style={[styles.caption, { color: colors.mutedForeground }]}>
          {isToday
            ? overview
              ? `${days.length}-day listening activity`
              : 'Today'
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
              accessibilityLabel={`${day.day}, ${day.count} listeners`}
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
      {overview && (
        <View style={[styles.line, styles.chartFooter, { borderColor: colors.hairline }]}>
          <Text style={[styles.caption, { color: colors.mutedForeground }]}>Plays today</Text>
          <Text style={[styles.title, { color: colors.foreground }]}>
            {overview.playsToday.toLocaleString()}
          </Text>
        </View>
      )}
    </View>
  );
}

export function OverviewMetrics({
  data,
  showReports,
}: {
  data: AdminDashboard;
  showReports: boolean;
}) {
  const { colors } = useTheme();
  return (
    <>
      {data.analytics ? (
        <ListenerChart days={data.listenersByDay} overview={data.listening} />
      ) : (
        <MetricGrid
          metrics={[
            { label: 'Listeners · last 24h', value: data.listening.listenersToday },
            { label: 'Plays · last 24h', value: data.listening.playsToday },
          ]}
        />
      )}
      <View style={styles.section}>
        <Text
          accessibilityRole='header'
          style={[styles.sectionTitle, { color: colors.foreground }]}
        >
          At a glance
        </Text>
        <MetricGrid
          metrics={[
            {
              label: 'People',
              value: data.users.total,
              detail: `${data.users.newThisWeek} joined in 7 days`,
            },
            { label: 'Online now', value: data.onlineNow },
            {
              label: data.analytics ? 'Messages today' : 'Messages · last 24h',
              value: data.messagesToday,
            },
            ...(showReports
              ? [{ label: 'Exit reports', value: data.crashesThisWeek, detail: 'Last 7 days' }]
              : []),
          ]}
        />
      </View>
    </>
  );
}

export function ManageLinks({
  links,
  accountStatus,
}: {
  links: { label: string; onPress: () => void }[];
  accountStatus?: string;
}) {
  const { colors } = useTheme();
  if (!links.length && !accountStatus) return null;

  return (
    <View style={styles.section}>
      {links.length > 0 && (
        <>
          <Text
            accessibilityRole='header'
            style={[styles.sectionTitle, { color: colors.foreground }]}
          >
            Manage
          </Text>
          <View style={[styles.links, { backgroundColor: colors.card }]}>
            {links.map(({ label, onPress }, index) => (
              <PressableScale
                key={label}
                accessibilityRole='button'
                onPress={onPress}
                style={[
                  styles.link,
                  index > 0 && styles.linkDivider,
                  { borderColor: colors.hairline },
                ]}
              >
                <Text style={[styles.linkText, { color: colors.foreground }]}>{label}</Text>
                <Feather name='chevron-right' size={12} color={colors.mutedForeground} />
              </PressableScale>
            ))}
          </View>
        </>
      )}
      {accountStatus && (
        <Text style={[styles.sectionTitle, styles.caption, { color: colors.mutedForeground }]}>
          {accountStatus}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  sectionTitle: { marginHorizontal: 16, fontSize: 15, fontWeight: '600' },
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
  chartFooter: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 12, paddingTop: 10 },
  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: 16,
    paddingHorizontal: 14,
    borderRadius: 16,
  },
  metric: { width: '50%', gap: 2, paddingVertical: 11, paddingRight: 8 },
  metricRight: { paddingLeft: 13, borderLeftWidth: StyleSheet.hairlineWidth },
  metricLower: { borderTopWidth: StyleSheet.hairlineWidth },
  metricValue: { fontFamily: fonts.display, fontSize: 23, fontVariant: ['tabular-nums'] },
  links: { flexDirection: 'row', marginHorizontal: 16, borderRadius: 16 },
  link: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 4,
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    gap: 1,
  },
  linkDivider: { borderLeftWidth: StyleSheet.hairlineWidth },
  linkText: { flexShrink: 1, fontSize: 12, fontWeight: '600', textAlign: 'center' },
});
