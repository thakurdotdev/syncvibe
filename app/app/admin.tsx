import { useUser } from '@/context/UserContext';
import { CreatorReport } from '@/components/admin/CreatorReport';
import {
  AnalyticsSummary,
  ListeningQuality,
  RangePicker,
  Releases,
  RoomActivity,
} from '@/components/admin/Analytics';
import { AssistantAccess } from '@/components/admin/AssistantAccess';
import { Heading, LivePanel, Note, openPanel, People, useLive } from '@/components/admin/Live';
import { ListenerChart, MetricGrid } from '@/components/admin/Overview';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { StackHeader } from '@/components/ui/AppHeader';
import { Tabs } from '@/components/ui/tabs';
import { useTheme } from '@/context/ThemeContext';
import {
  adminApi,
  adminKeys,
  platformName,
  useAdminAccess,
  type AnalyticsRange,
  type DayCount,
} from '@/lib/admin';
import useApi from '@/utils/hooks/useApi';
import Ionicons from '@expo/vector-icons/Ionicons';
import { DeckTabs, type DeckTab } from '@/components/music/deck/DeckTabs';
import { deckBottom, DECK_SIDE, PILL_HEIGHT } from '@/components/music/deck/constants';
import { BlurTargetView } from 'expo-blur';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { useQuery } from '@tanstack/react-query';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UserDirectory } from './admin-users';

type Glyph = keyof typeof Ionicons.glyphMap;
function tabIcon(outline: Glyph, solid: Glyph): DeckTab['Icon'] {
  return function AdminIcon({ color, filled }) {
    return <Ionicons name={filled ? solid : outline} size={23} color={color} />;
  };
}
const icons = {
  Overview: tabIcon('grid-outline', 'grid'),
  Live: tabIcon('radio-outline', 'radio'),
  Users: tabIcon('people-outline', 'people'),
  Analytics: tabIcon('bar-chart-outline', 'bar-chart'),
  System: tabIcon('settings-outline', 'settings'),
};

const filters = [
  { id: 'Live', label: 'All' },
  { id: 'Listening', label: 'Listening' },
  { id: 'In rooms', label: 'In rooms' },
];
const comparison = (days?: DayCount[]) => {
  const today = days?.at(-1),
    previous = days?.at(-2);
  if (!today || !previous) return undefined;
  const diff = today.count - previous.count;
  return diff === 0
    ? 'Same as yesterday'
    : (diff > 0 ? '+' : '') + diff.toLocaleString() + ' vs yesterday';
};
export default function AdminScreen() {
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const { panel, room } = useLocalSearchParams<{ panel?: string; room?: string }>();
  const api = useApi();
  const { user } = useUser();
  const { can, any } = useAdminAccess();
  const dashboard = can('dashboard.view'),
    users = can('users.view'),
    liveAllowed = dashboard && users,
    releases = can('app.releases'),
    crashes = can('app.crashes');
  const blurTarget = useRef<View>(null);
  const keyboardVisible = useKeyboardVisible(!panel);
  const showBar = !panel && !keyboardVisible;
  const offset = deckBottom(bottom);
  const clearance = showBar ? offset + PILL_HEIGHT + 16 : bottom + 16;
  const permissions = {
    Overview: dashboard,
    Live: liveAllowed,
    Users: users,
    Analytics: dashboard,
    System:
      can('themes.manage') ||
      releases ||
      crashes ||
      can('feedback.manage') ||
      can('audit.view') ||
      can('assistant.manage'),
  };
  const available = (Object.keys(icons) as (keyof typeof icons)[]).filter(
    (name) => permissions[name]
  );
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState('Live');
  const [refreshing, setRefreshing] = useState(false);
  const [range, setRange] = useState<AnalyticsRange>(7);
  const current = panel ?? available.find((name) => name === selected) ?? available[0] ?? 'System';
  const isLive = ['Live', 'Listening', 'Live rooms', 'Shared rooms', 'Room'].includes(current);
  const overview = current === 'Overview';
  const showLive = liveAllowed && (overview || isLive);
  const live = useLive(showLive);
  const ranged = ['Analytics', 'Plays', 'Messages', 'Room usage', 'Activation'].includes(current);
  const showStats = dashboard && (overview || ranged || (current === 'Releases' && crashes));
  const days = ranged ? range : 7;
  const stats = useQuery({
    queryKey: adminKeys.dashboard(days),
    queryFn: () => adminApi.dashboard(api, days),
    enabled: showStats,
    staleTime: 30000,
  });
  if (!any) return <Redirect href='/(tabs)/profile' />;
  const data = stats.data,
    a = data?.analytics;
  const waitingForContent =
    !refreshing &&
    !(showLive && live.data) &&
    !(showStats && data) &&
    ((showLive && live.isPending) || (showStats && stats.isPending));
  const playMetrics = data
    ? [
        {
          label: 'Plays',
          value: data.listening.playsToday,
          detail: comparison(a?.playsByDay),
          onPress: () => openPanel('Plays'),
        },
        {
          label: 'Messages',
          value: data.messagesToday,
          detail: comparison(a?.messagesByDay),
          onPress: () => openPanel('Messages'),
        },
      ]
    : [];
  const reports = () => router.push('/admin-crashes');
  const total = a?.playsByDay?.reduce((sum, d) => sum + d.count, 0) ?? 0;
  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title={current} />
      <BlurTargetView ref={blurTarget} style={styles.root}>
        {current === 'Users' && users ? (
          <UserDirectory embedded bottomClearance={clearance} />
        ) : (
          <ScrollView
            key={current}
            contentContainerStyle={[styles.body, { paddingBottom: clearance + 8 }]}
            refreshControl={
              showLive || showStats ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={async () => {
                    setRefreshing(true);
                    try {
                      await Promise.all([showStats && stats.refetch(), showLive && live.refetch()]);
                    } finally {
                      setRefreshing(false);
                    }
                  }}
                  colors={[colors.primary]}
                  tintColor={colors.primary}
                />
              ) : undefined
            }
          >
            {showLive && current === 'Live' && (
              <Tabs
                tabs={filters}
                activeTab={filter}
                onTabChange={setFilter}
                variant='segmented'
                size='sm'
              />
            )}
            {waitingForContent && <ActivityIndicator color={colors.primary} />}
            {showLive && (
              <LivePanel
                query={live}
                panel={current === 'Live' ? filter : current}
                roomId={Number(room)}
              />
            )}
            {showStats && (
              <>
                {ranged && <RangePicker range={range} onChange={setRange} />}
                {stats.isError ? <Note>{stats.error.message}. Pull down to retry.</Note> : null}
                {data && overview && (
                  <>
                    <Heading
                      title='Today · UTC'
                      link='Analytics'
                      onPress={() => openPanel('Analytics')}
                    />
                    <MetricGrid
                      metrics={[
                        {
                          label: 'Total users',
                          value: data.users.total,
                          detail: data.users.newThisWeek + ' joined in 7 days',
                          onPress: users ? () => router.push('/admin-users') : undefined,
                        },
                        {
                          label: 'New users',
                          value: data.signupsByDay.at(-1)?.count ?? 0,
                          detail: comparison(data.signupsByDay),
                          onPress: users
                            ? () =>
                                router.push({
                                  pathname: '/admin-users',
                                  params: { filter: 'today' },
                                })
                            : undefined,
                        },
                        ...playMetrics,
                      ]}
                    />
                    {!liveAllowed && <Note>{data.onlineNow} online</Note>}
                    {liveAllowed && live.data && !live.isError && (
                      <>
                        <Heading
                          title='Online now'
                          link={'View all ' + live.data.people.length}
                          onPress={() => openPanel('Live')}
                        />
                        <People people={live.data.people.slice(0, 3)} />
                      </>
                    )}
                    {crashes && (
                      <SettingsGroup title='App health' card>
                        <SettingsRow
                          icon='alert-circle'
                          label='Crash reports'
                          detail='Last 7 days'
                          value={String(data.crashesThisWeek)}
                          onPress={() => {
                            const end = Date.now();
                            router.push({
                              pathname: '/admin-crashes',
                              params: {
                                start: new Date(end - 604800000).toISOString(),
                                end: new Date(end).toISOString(),
                              },
                            });
                          }}
                        />
                      </SettingsGroup>
                    )}
                  </>
                )}
                {data && !overview && !a && (
                  <Note>Analytics unavailable. Pull down to refresh.</Note>
                )}
                {data && a && current === 'Analytics' && (
                  <>
                    <ListenerChart days={data.listenersByDay} />
                    <Heading title='Today · UTC' />
                    <MetricGrid metrics={playMetrics} />
                    <SettingsGroup card>
                      <SettingsRow
                        icon='user-plus'
                        label='Activation'
                        detail='Sign-ups, first listens and returns'
                        onPress={() => openPanel('Activation')}
                      />
                      <SettingsRow
                        icon='radio'
                        label='Room usage'
                        detail='Shared playback and returning groups'
                        onPress={() => openPanel('Room usage')}
                      />
                      {crashes && (
                        <SettingsRow
                          icon='package'
                          label='Release health'
                          onPress={() => openPanel('Releases')}
                        />
                      )}
                    </SettingsGroup>
                  </>
                )}
                {data && a && current === 'Activation' && (
                  <>
                    <ListenerChart days={data.signupsByDay} unit='sign-ups' />
                    <AnalyticsSummary data={a} />
                  </>
                )}
                {a && current === 'Plays' && (
                  <>
                    {a.playsByDay && <ListenerChart days={a.playsByDay} unit='plays' />}
                    {a.completed !== undefined && (
                      <Note>
                        {a.completed} of {total} plays completed over {range} days
                        {total ? ' · ' + Math.round((100 * a.completed) / total) + '%' : ''}
                      </Note>
                    )}
                    <ListeningQuality items={a.listeningQuality} />
                    {!!a.topTracks?.length && (
                      <SettingsGroup title='Top tracks' card>
                        {a.topTracks.map((song, index) => (
                          <SettingsRow
                            key={index}
                            icon='music'
                            label={song.name || 'Unknown track'}
                            detail={song.artist}
                            value={String(song.plays)}
                          />
                        ))}
                      </SettingsGroup>
                    )}
                  </>
                )}
                {a && current === 'Messages' && (
                  <>
                    {a.messagesByDay ? (
                      <ListenerChart days={a.messagesByDay} unit='messages' />
                    ) : (
                      <Note>Message trends unavailable.</Note>
                    )}
                    {a.messagesByPlatform?.length ? (
                      <SettingsGroup title='Today · UTC' card>
                        {a.messagesByPlatform.map((item) => (
                          <SettingsRow
                            key={String(item.platform)}
                            icon={item.platform === 'app' ? 'smartphone' : 'monitor'}
                            label={platformName(item.platform)}
                            value={String(item.count)}
                          />
                        ))}
                      </SettingsGroup>
                    ) : (
                      <Note>No platform counts for today.</Note>
                    )}
                  </>
                )}
                {a && current === 'Room usage' && <RoomActivity rooms={a.rooms} />}
                {a && current === 'Releases' && crashes && <Releases releases={a.releases ?? []} />}
              </>
            )}
            {dashboard && user?.isFounder && current === 'Analytics' && (
              <CreatorReport userid={user.userid} />
            )}
            {current === 'System' && (
              <>
                {crashes && (
                  <SettingsGroup title='Reliability' card>
                    <SettingsRow icon='alert-circle' label='Crash reports' onPress={reports} />
                    {dashboard && (
                      <SettingsRow
                        icon='package'
                        label='Release health'
                        onPress={() => openPanel('Releases')}
                      />
                    )}
                  </SettingsGroup>
                )}
                {(can('themes.manage') ||
                  releases ||
                  can('audit.view') ||
                  can('feedback.manage')) && (
                  <SettingsGroup title='Administration' card>
                    {can('billing.manage') && (
                      <SettingsRow
                        icon='credit-card'
                        label='Billing'
                        detail='Razorpay, Pro pricing and memberships'
                        onPress={() => router.push('/admin-billing')}
                      />
                    )}
                    {can('themes.manage') && (
                      <SettingsRow
                        icon='image'
                        label='Profile themes'
                        detail='Manage covers and Pro access'
                        onPress={() => router.push('/admin-themes')}
                      />
                    )}
                    {releases && (
                      <SettingsRow
                        icon='smartphone'
                        label='Android releases'
                        detail='Manage published versions and APKs'
                        onPress={() => router.push('/admin-releases')}
                      />
                    )}
                    {can('feedback.manage') && (
                      <SettingsRow
                        icon='inbox'
                        label='Feedback inbox'
                        detail='Suggestions and problem reports'
                        onPress={() => router.push('/admin-feedback')}
                      />
                    )}
                    {can('audit.view') && (
                      <SettingsRow
                        icon='list'
                        label='Audit log'
                        detail='Account, moderation and release changes'
                        onPress={() => router.push('/admin-audit')}
                      />
                    )}
                  </SettingsGroup>
                )}
                {can('assistant.manage') && <AssistantAccess />}
              </>
            )}
          </ScrollView>
        )}
      </BlurTargetView>
      {showBar && (
        <View style={[styles.nav, { bottom: offset }]}>
          <DeckTabs
            activeSegment={current}
            blurTarget={blurTarget}
            items={available.map((name) => ({
              name,
              label: name,
              Icon: icons[name],
              onPress: () => {
                setSelected(name);
                setFilter('Live');
              },
            }))}
          />
        </View>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { paddingTop: 12, gap: 14 },
  nav: { position: 'absolute', left: DECK_SIDE, right: DECK_SIDE, height: PILL_HEIGHT },
});
