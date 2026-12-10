import { InfiniteList } from '@/components/admin/InfiniteList';
import { startsDay, TimelineRow } from '@/components/admin/TimelineRow';
import { StackHeader } from '@/components/ui/AppHeader';
import { useTheme } from '@/context/ThemeContext';
import {
  adminApi,
  adminKeys,
  crashTitle,
  useAdminAccess,
  type CrashFilter,
  type CrashSummary,
} from '@/lib/admin';
import useApi from '@/utils/hooks/useApi';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

/** Crash reports the app sent, newest first; one account's with `userId`. */
export default function AdminCrashesScreen() {
  const { colors } = useTheme();
  const api = useApi();
  const { can } = useAdminAccess();
  const { userId, version, signature, start, end } = useLocalSearchParams<{
    userId?: string;
    version?: string;
    signature?: string;
    start?: string;
    end?: string;
  }>();
  const filters: CrashFilter = { version, signature, start, end };
  const forUser = userId ? Number(userId) : undefined;

  const crashes = useInfiniteQuery({
    queryKey: adminKeys.crashes(forUser, filters),
    queryFn: ({ pageParam }) =>
      adminApi.crashes(api, { before: pageParam, userId: forUser, ...filters }),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    enabled: can('app.crashes'),
  });

  if (!can('app.crashes')) return <Redirect href='/admin' />;

  const items = crashes.data?.pages.flatMap((page) => page.crashes) ?? [];

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title={version ? `Crash reports · v${version}` : 'Crash reports'} />
      <InfiniteList<CrashSummary>
        query={crashes}
        items={items}
        keyOf={(crash) => String(crash.id)}
        empty='No crash reports.'
        renderItem={({ item, index }) => (
          <TimelineRow
            at={item.at}
            icon='alert-triangle'
            tone='destructive'
            title={crashTitle(item)}
            detail={item.message ?? item.description}
            meta={[
              item.appVersion && `v${item.appVersion}`,
              !forUser && item.user && `@${item.user.username}`,
            ]
              .filter(Boolean)
              .join(' · ')}
            showDay={startsDay(items, index)}
            onPress={() =>
              router.push({ pathname: '/admin-crash', params: { id: String(item.id) } })
            }
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
