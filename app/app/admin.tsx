import { DayBars, StatGrid, StatTile } from '@/components/admin/Dashboard';
import { DECK_CLEARANCE } from '@/components/music/UnifiedBottomDeck';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { StackHeader } from '@/components/ui/AppHeader';
import { useTheme } from '@/context/ThemeContext';
import { adminApi, adminKeys, useAdminAccess } from '@/lib/admin';
import useApi from '@/utils/hooks/useApi';
import { useQuery } from '@tanstack/react-query';
import { Redirect, router } from 'expo-router';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

/** The admin portal's first screen: how SyncVibe is doing, and the way into each part. */
export default function AdminScreen() {
  const { colors } = useTheme();
  const api = useApi();
  const { can, any } = useAdminAccess();
  const showDashboard = can('dashboard.view');

  const dashboard = useQuery({
    queryKey: adminKeys.dashboard,
    queryFn: () => adminApi.dashboard(api),
    enabled: showDashboard,
    staleTime: 30 * 1000,
  });

  if (!any) return <Redirect href='/(tabs)/profile' />;

  const data = dashboard.data;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title='Admin' />
      <ScrollView
        showsVerticalScrollIndicator={false}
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
        {showDashboard ? (
          dashboard.isPending ? (
            <ActivityIndicator color={colors.primary} style={styles.loader} />
          ) : dashboard.isError ? (
            <Text style={[styles.error, { color: colors.mutedForeground }]}>
              {dashboard.error.message}. Pull down to try again.
            </Text>
          ) : data ? (
            <View style={styles.section}>
              <StatGrid>
                <StatTile
                  label='People'
                  value={data.users.total}
                  detail={`${data.users.newThisWeek} new this week`}
                />
                <StatTile label='Online now' value={data.onlineNow} />
                <StatTile
                  label='Listened today'
                  value={data.listening.listenersToday}
                  detail={`${data.listening.listenersThisWeek} this week`}
                />
                <StatTile
                  label='Plays today'
                  value={data.listening.playsToday}
                  detail={`${data.listening.playsThisWeek.toLocaleString()} this week`}
                />
                <StatTile label='Messages today' value={data.messagesToday} />
                <StatTile
                  label='Crashes'
                  value={data.crashesThisWeek}
                  detail='in the last 7 days'
                />
                <StatTile
                  label='Unverified'
                  value={data.users.total - data.users.verified}
                  detail='email not confirmed'
                />
                <StatTile label='Suspended' value={data.users.suspended} />
              </StatGrid>
              <DayBars title='Sign-ups' days={data.signupsByDay} />
              <DayBars title='Listeners' days={data.listenersByDay} />
            </View>
          ) : null
        ) : null}

        <SettingsGroup title='Manage' card>
          {can('users.view') ? (
            <SettingsRow
              icon='users'
              label='Users'
              detail='Search, suspend, sign out, clear profiles'
              onPress={() => router.push('/admin-users')}
            />
          ) : null}
          {can('audit.view') ? (
            <SettingsRow
              icon='book-open'
              label='Audit log'
              detail='Every action taken here, and why'
              onPress={() => router.push('/admin-audit')}
            />
          ) : null}
          {can('app.crashes') ? (
            <SettingsRow
              icon='alert-triangle'
              label='Crash reports'
              detail='How the app closed when it wasn’t asked to'
              onPress={() => router.push('/admin-crashes')}
            />
          ) : null}
        </SettingsGroup>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingTop: 8, gap: 28 },
  section: { gap: 12 },
  loader: { paddingVertical: 40 },
  error: { fontSize: 14, paddingHorizontal: 20, paddingVertical: 24, textAlign: 'center' },
});
