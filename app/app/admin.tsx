import {
  AnalyticsSummary,
  ListeningQuality,
  RangePicker,
  Releases,
  RoomActivity,
} from '@/components/admin/Analytics';
import { DayBars } from '@/components/admin/Dashboard';
import { ListenerChart, ManageLinks, OverviewMetrics } from '@/components/admin/Overview';
import { DECK_CLEARANCE } from '@/components/music/UnifiedBottomDeck';
import { StackHeader } from '@/components/ui/AppHeader';
import { Tabs, type TabItem } from '@/components/ui/tabs';
import { useTheme } from '@/context/ThemeContext';
import { adminApi, adminKeys, useAdminAccess, type AnalyticsRange } from '@/lib/admin';
import useApi from '@/utils/hooks/useApi';
import { useQuery } from '@tanstack/react-query';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

type AdminTab = 'overview' | 'listening' | 'rooms' | 'releases';
const ANALYTICS_TABS: TabItem<AdminTab>[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'listening', label: 'Listening' },
  { id: 'rooms', label: 'Rooms' },
  { id: 'releases', label: 'Releases' },
];

export default function AdminScreen() {
  const { colors } = useTheme();
  const api = useApi();
  const { can, any } = useAdminAccess();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [range, setRange] = useState<AnalyticsRange>(7);
  const showDashboard = can('dashboard.view');
  const showReleases = can('app.crashes');
  const activeTab = showDashboard && (tab !== 'releases' || showReleases) ? tab : 'overview';
  const showRange = activeTab === 'listening' || activeTab === 'rooms';
  const days = showRange ? range : 7;

  const dashboard = useQuery({
    queryKey: adminKeys.dashboard(days),
    queryFn: () => adminApi.dashboard(api, days),
    enabled: showDashboard,
    staleTime: 30_000,
  });

  if (!any) return <Redirect href='/(tabs)/profile' />;

  const data = dashboard.data;
  const analytics = data?.analytics;
  const links = [
    ...(can('users.view') ? [{ label: 'Users', onPress: () => router.push('/admin-users') }] : []),
    ...(can('audit.view')
      ? [{ label: 'Audit log', onPress: () => router.push('/admin-audit') }]
      : []),
    ...(showReleases
      ? [{ label: 'Crash reports', onPress: () => router.push('/admin-crashes') }]
      : []),
  ];

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title='Admin' />
      {showDashboard && (
        <Tabs
          tabs={showReleases ? ANALYTICS_TABS : ANALYTICS_TABS.slice(0, -1)}
          activeTab={activeTab}
          onTabChange={setTab}
          variant='underlined'
          size='sm'
          scrollable={false}
          containerStyle={[styles.tabs, { borderBottomColor: colors.hairline }]}
          tabStyle={styles.tab}
          activeTabStyle={{ borderBottomColor: colors.foreground }}
          activeTextStyle={{ color: colors.foreground }}
        />
      )}
      <ScrollView
        key={activeTab}
        contentContainerStyle={[styles.content, { paddingBottom: DECK_CLEARANCE }]}
        refreshControl={
          showDashboard ? (
            <RefreshControl
              refreshing={dashboard.isRefetching}
              onRefresh={() => void dashboard.refetch()}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          ) : undefined
        }
      >
        {showRange && <RangePicker range={range} onChange={setRange} />}
        {showDashboard && dashboard.isPending && (
          <ActivityIndicator style={styles.loader} color={colors.primary} />
        )}
        {showDashboard && dashboard.isError && !data && (
          <Text style={[styles.message, { color: colors.mutedForeground }]}>
            {dashboard.error.message}. Pull down to try again.
          </Text>
        )}
        {showDashboard && data && activeTab !== 'overview' && !analytics && (
          <Text style={[styles.message, { color: colors.mutedForeground }]}>
            Analytics are unavailable. Pull down to refresh.
          </Text>
        )}
        {activeTab === 'overview' && (
          <>
            {showDashboard && data && <OverviewMetrics data={data} showReports={showReleases} />}
            <ManageLinks
              links={links}
              accountStatus={
                showDashboard && data
                  ? `${(data.users.total - data.users.verified).toLocaleString()} unverified · ${data.users.suspended.toLocaleString()} suspended`
                  : undefined
              }
            />
          </>
        )}
        {activeTab === 'listening' && data && analytics && (
          <>
            <ListenerChart days={data.listenersByDay} />
            <AnalyticsSummary data={analytics} />
            <ListeningQuality items={analytics.listeningQuality} />
            <DayBars title='Sign-ups' days={data.signupsByDay} />
          </>
        )}
        {activeTab === 'rooms' && analytics && <RoomActivity rooms={analytics.rooms} />}
        {activeTab === 'releases' && analytics && showReleases && (
          <Releases releases={analytics.releases ?? []} />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabs: {
    gap: 0,
    marginVertical: 0,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tab: { flex: 1, paddingHorizontal: 2, minHeight: 44 },
  content: { paddingTop: 14, gap: 16 },
  loader: { paddingVertical: 32 },
  message: { paddingHorizontal: 20, paddingVertical: 24, textAlign: 'center' },
});
