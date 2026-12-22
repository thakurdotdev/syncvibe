import PressableScale from '@/components/ui/PressableScale';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { useTheme } from '@/context/ThemeContext';
import {
  crashTitle,
  platformName,
  type ActivityPlatform,
  type AdminDashboard,
  type AnalyticsRange,
  type ListeningBreakdown,
  type ReleaseHealth,
} from '@/lib/admin';
import { BUTTON_PRESS_SCALE } from '@/lib/motion';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { DashboardHeading } from './Dashboard';
import { openPanel } from './Live';
import { useAdminAccess } from '@/lib/admin';
import { MetricGrid } from './Overview';

const ranges = [7, 30] as const;
const platforms = ['app', 'web'] as const;
const sources = {
  direct: 'Direct',
  queue: 'Queue',
  recommendation: 'Play next',
  resume: 'Resumed',
};

const count = (value: number) => value.toLocaleString();
const percent = (part: number, total: number) =>
  total > 0 ? `${Math.round((part / total) * 100)}%` : '—';
const ratio = (part: number, total: number) => `${count(part)} of ${count(total)}`;

function Options<T extends string | number>({
  options,
  selected,
  onSelect,
  label,
}: {
  options: readonly T[];
  selected: T;
  onSelect: (value: T) => void;
  label: (value: T) => string;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.options}>
      {options.map((value) => (
        <PressableScale
          key={value}
          onPress={() => onSelect(value)}
          accessibilityRole='button'
          accessibilityState={{ selected: selected === value }}
          scaleTo={BUTTON_PRESS_SCALE}
          style={[
            styles.option,
            { backgroundColor: selected === value ? colors.primary : colors.raised },
          ]}
        >
          <Text
            style={{ color: selected === value ? colors.primaryForeground : colors.foreground }}
          >
            {label(value)}
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}

export const RangePicker = ({
  range,
  onChange,
}: {
  range: AnalyticsRange;
  onChange: (value: AnalyticsRange) => void;
}) => (
  <Options
    options={ranges}
    selected={range}
    onSelect={onChange}
    label={(value) => `${value} days`}
  />
);

function Note({ children }: { children: string }) {
  const { colors } = useTheme();
  return <Text style={[styles.note, { color: colors.mutedForeground }]}>{children}</Text>;
}

const openReleaseReports = ({ version, start, end }: ReleaseHealth, signature?: string) =>
  router.push({
    pathname: '/admin-crashes',
    params: { version, start, end, ...(signature ? { signature } : {}) },
  });

export function AnalyticsSummary({ data }: { data: NonNullable<AdminDashboard['analytics']> }) {
  const { activation } = data;
  return (
    <View style={styles.section}>
      <DashboardHeading>New listeners</DashboardHeading>
      <MetricGrid
        metrics={[
          {
            label: 'First listen',
            value: percent(activation.activated, activation.signups),
            detail: `${ratio(activation.activated, activation.signups)} signups`,
          },
          {
            label: 'Returned in week 1',
            value: percent(activation.returned, activation.eligibleToReturn),
            detail: `${ratio(activation.returned, activation.eligibleToReturn)} listeners`,
          },
        ]}
      />
      <Note>
        First listen is 30 seconds within 24 hours of signup. Returns are 30-second listens on
        another UTC day in the first week. Only accounts with a full window count.
      </Note>
    </View>
  );
}

export function ListeningQuality({ items }: { items: ListeningBreakdown[] }) {
  const [platform, setPlatform] = useState<ActivityPlatform>('app');
  const rows = items.filter((item) => item.platform === platform);
  return (
    <View style={styles.section}>
      <DashboardHeading>Listening quality</DashboardHeading>
      <Options
        options={platforms}
        selected={platform}
        onSelect={setPlatform}
        label={platformName}
      />
      {rows.length ? (
        <ListeningRows rows={rows} />
      ) : (
        <Note>No play events recorded for this platform in this period.</Note>
      )}
      <Note>
        Median minutes are per listener in the selected period. A quick skip is pressing Next before
        30 seconds.
      </Note>
    </View>
  );
}

function ListeningRows({ rows }: { rows: ListeningBreakdown[] }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.listeningCard, { backgroundColor: colors.card }]}>
      {rows.map((row, index) => (
        <View
          key={row.source ?? 'total'}
          style={[
            styles.listeningRow,
            index > 0 && {
              borderTopColor: colors.hairline,
              borderTopWidth: StyleSheet.hairlineWidth,
            },
          ]}
        >
          <Text style={[styles.listeningTitle, { color: colors.foreground }]}>
            {row.source ? sources[row.source] : 'All plays'}
          </Text>
          <Text style={{ color: colors.mutedForeground }}>
            {`${count(row.plays)} plays · ${row.listeners ? `${row.medianMinutes.toFixed(1)} min median` : 'No listening time recorded'}`}
          </Text>
          <Text style={[styles.outcomes, { color: colors.mutedForeground }]}>
            {`${count(row.quickSkips)} quick skips (${percent(row.quickSkips, row.plays)}) · ${count(row.errors)} errors (${percent(row.errors, row.plays)})`}
          </Text>
        </View>
      ))}
    </View>
  );
}

const releaseHours = (release: ReleaseHealth) => {
  const hours = (Date.parse(release.end) - Date.parse(release.start)) / 3_600_000;
  return hours < 1
    ? 'first hour so far'
    : hours === 168
      ? 'first 7 days'
      : `first ${Math.floor(hours)} hours`;
};

function ReleaseCard({ release, latest }: { release: ReleaseHealth; latest: boolean }) {
  const { colors } = useTheme();
  const { version, start, end, groups } = release;
  const adoption =
    release.versionedListeners > 0 ? release.listeners / release.versionedListeners : null;
  return (
    <View style={[styles.release, { backgroundColor: colors.card }]}>
      <View style={styles.line}>
        <Text
          accessibilityRole='header'
          style={[styles.listeningTitle, { color: colors.foreground }]}
        >
          v{version}
        </Text>
        <Text style={[styles.outcomes, { color: colors.mutedForeground }]}>
          {latest ? 'Latest · ' : ''}
          {releaseHours(release)}
        </Text>
      </View>
      <PressableScale
        onPress={() => openReleaseReports(release)}
        disabled={start === end}
        accessibilityRole='button'
        style={[styles.line, styles.releaseRow, { borderColor: colors.hairline }]}
      >
        <Text style={{ color: colors.foreground }}>Reports</Text>
        <Text style={{ color: colors.foreground }}>
          {count(release.reports)} · {count(release.affected)} affected ›
        </Text>
      </PressableScale>
      {adoption === null ? (
        <Text style={[styles.outcomes, { color: colors.mutedForeground }]}>
          No versioned listens recorded
        </Text>
      ) : (
        <>
          <View style={styles.line}>
            <Text style={{ color: colors.foreground }}>Version adoption</Text>
            <Text style={{ color: colors.foreground }}>
              {percent(release.listeners, release.versionedListeners)}
            </Text>
          </View>
          <View style={[styles.progress, { backgroundColor: colors.hairline }]}>
            <View
              style={[
                styles.fill,
                { width: `${adoption * 100}%`, backgroundColor: colors.foreground },
              ]}
            />
          </View>
          <Text style={[styles.outcomes, { color: colors.mutedForeground }]}>
            {ratio(release.listeners, release.versionedListeners)} versioned listeners
          </Text>
          {release.listeners > 0 && (
            <Text style={[styles.outcomes, { color: colors.mutedForeground }]}>
              {percent(release.affectedListeners, release.listeners)} of this version’s listeners
              reported an issue
            </Text>
          )}
        </>
      )}
      {groups.map((group) => (
        <PressableScale
          key={group.signature}
          onPress={() => openReleaseReports(release, group.signature)}
          accessibilityRole='button'
          style={[styles.line, styles.releaseRow, { borderColor: colors.hairline }]}
        >
          <View style={styles.reportTitle}>
            <Text style={{ color: colors.foreground }}>{crashTitle(group)}</Text>
            <Text style={[styles.outcomes, { color: colors.mutedForeground }]}>
              {count(group.reports)} reports · {count(group.affected)} accounts
            </Text>
          </View>
          <Text style={{ color: colors.mutedForeground }} accessibilityElementsHidden>
            ›
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}

export function RoomActivity({
  rooms,
}: {
  rooms: NonNullable<AdminDashboard['analytics']>['rooms'];
}) {
  const { can } = useAdminAccess();
  const { colors } = useTheme();
  return (
    <View style={styles.details}>
      <PressableScale
        accessibilityRole='button'
        disabled={!can('users.view')}
        onPress={() => openPanel('Shared rooms')}
        style={[styles.release, { backgroundColor: colors.card }]}
      >
        <View style={styles.line}>
          <Text
            accessibilityRole='header'
            style={[styles.listeningTitle, { color: colors.foreground }]}
          >
            Shared rooms now
          </Text>
          <Text style={[styles.outcomes, { color: colors.mutedForeground }]}>Live</Text>
        </View>
        <Text style={[styles.liveCount, { color: colors.foreground }]}>{count(rooms.live)}</Text>
        <Text style={[styles.outcomes, { color: colors.mutedForeground }]}>
          Rooms with two or more connected listeners
        </Text>
      </PressableScale>
      <SettingsGroup title='Room usage' card>
        <SettingsRow icon='plus-circle' label='Rooms created' value={count(rooms.created)} />
        <SettingsRow
          icon='headphones'
          label='Rooms with shared playback'
          detail='2+ listeners during playback'
          value={count(rooms.shared)}
        />
        <SettingsRow
          icon='repeat'
          label='Groups that returned'
          detail='Same listeners on multiple days'
          value={count(rooms.repeatingGroups)}
        />
      </SettingsGroup>
      <Note>Room history starts with the analytics update.</Note>
    </View>
  );
}

export function Releases({ releases }: { releases: ReleaseHealth[] }) {
  if (!releases.length) return <Note>No published releases found.</Note>;
  return (
    <View style={styles.details}>
      <Note>Compared over equal windows from publication, up to seven days.</Note>
      {releases.map((release, index) => (
        <ReleaseCard key={release.version} release={release} latest={index === 0} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  release: { marginHorizontal: 16, padding: 16, borderRadius: 16, gap: 8 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  releaseRow: { borderTopWidth: StyleSheet.hairlineWidth, minHeight: 44, paddingVertical: 5 },
  reportTitle: { flex: 1, minWidth: 0, gap: 2 },
  progress: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%' },
  liveCount: { fontSize: 38, fontWeight: '600', fontVariant: ['tabular-nums'] },
  details: { gap: 20 },
  listeningCard: { marginHorizontal: 16, paddingHorizontal: 16, borderRadius: 20 },
  listeningRow: { paddingVertical: 12, gap: 3 },
  listeningTitle: { fontSize: 15, fontWeight: '500' },
  outcomes: { fontSize: 12 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 },
  option: { borderRadius: 18, minHeight: 36, justifyContent: 'center', paddingHorizontal: 14 },
  note: { fontSize: 12, lineHeight: 17, paddingHorizontal: 20 },
});
