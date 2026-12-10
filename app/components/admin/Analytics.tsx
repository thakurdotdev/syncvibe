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
import { DashboardHeading, StatGrid, StatTile } from './Dashboard';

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
  const { activation, releases, rooms } = data;
  const latest = releases?.[0];
  return (
    <View style={styles.section}>
      <StatGrid>
        <StatTile
          label='First listen'
          value={percent(activation.activated, activation.signups)}
          detail={`${ratio(activation.activated, activation.signups)} signups`}
        />
        <StatTile
          label='Listened again'
          value={percent(activation.returned, activation.eligibleToReturn)}
          detail={`${ratio(activation.returned, activation.eligibleToReturn)} first listeners`}
        />
        {latest && (
          <StatTile
            label={`Reports · v${latest.version}`}
            value={latest.reports}
            detail={`${count(latest.affected)} accounts`}
            onPress={latest.start !== latest.end ? () => openReleaseReports(latest) : undefined}
          />
        )}
        <StatTile label='Shared rooms now' value={rooms.live} detail='2+ connected listeners' />
      </StatGrid>
      <Note>
        First listen means 30 seconds within 24 hours of joining. Returns are 30-second listens on
        another UTC day within the first week. Each rate includes signups with a full observation
        window.
      </Note>
    </View>
  );
}

function ListeningQuality({ items }: { items: ListeningBreakdown[] }) {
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

function ReleaseCard({ release }: { release: ReleaseHealth }) {
  const { version, start, end, groups } = release;
  const canOpen = start !== end;
  return (
    <SettingsGroup title={`v${version} · ${releaseHours(release)}`} card>
      <SettingsRow
        icon='alert-triangle'
        label={`${count(release.reports)} reports`}
        detail={`${count(release.affected)} affected accounts`}
        onPress={canOpen ? () => openReleaseReports(release) : undefined}
      />
      <SettingsRow
        icon='smartphone'
        label={
          release.listeners
            ? `${count(release.listeners)} Android listeners`
            : 'No versioned listens recorded'
        }
        detail={
          release.listeners
            ? `${percent(release.affectedListeners, release.listeners)} reported an issue (${ratio(release.affectedListeners, release.listeners)})`
            : undefined
        }
      />
      {release.versionedListeners > 0 && (
        <SettingsRow
          icon='download'
          label='Release adoption'
          detail={`${ratio(release.listeners, release.versionedListeners)} versioned listeners`}
          value={percent(release.listeners, release.versionedListeners)}
        />
      )}
      {groups.map((group) => (
        <SettingsRow
          key={group.signature}
          icon='layers'
          label={crashTitle(group)}
          detail={`${count(group.reports)} reports · ${count(group.affected)} accounts`}
          onPress={() => openReleaseReports(release, group.signature)}
        />
      ))}
    </SettingsGroup>
  );
}

export function AnalyticsDetails({ data }: { data: NonNullable<AdminDashboard['analytics']> }) {
  const { listeningQuality, releases, rooms } = data;
  return (
    <View style={styles.details}>
      <ListeningQuality items={listeningQuality} />
      <SettingsGroup title='Rooms' card>
        <SettingsRow icon='plus-circle' label='Rooms created' value={count(rooms.created)} />
        <SettingsRow
          icon='headphones'
          label='Rooms that played with 2+ listeners'
          value={count(rooms.shared)}
        />
        <SettingsRow
          icon='repeat'
          label='Groups that listened on multiple days'
          detail='Same set of listeners'
          value={count(rooms.repeatingGroups)}
        />
      </SettingsGroup>
      <Note>Room history starts with this analytics update.</Note>
      {releases && (
        <View style={styles.section}>
          <DashboardHeading>Android release health</DashboardHeading>
          {releases.length ? (
            releases.map((release) => <ReleaseCard key={release.version} release={release} />)
          ) : (
            <Note>No published releases found.</Note>
          )}
          {releases.length > 0 && (
            <Note>
              Versions use equal time windows from publication, up to seven days. Native exit
              reports without a stack are grouped by exit reason.
            </Note>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  details: { gap: 20 },
  listeningCard: { marginHorizontal: 16, paddingHorizontal: 16, borderRadius: 20 },
  listeningRow: { paddingVertical: 12, gap: 3 },
  listeningTitle: { fontSize: 15, fontWeight: '500' },
  outcomes: { fontSize: 12 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 },
  option: { borderRadius: 18, minHeight: 36, justifyContent: 'center', paddingHorizontal: 14 },
  note: { fontSize: 12, lineHeight: 17, paddingHorizontal: 20 },
});
