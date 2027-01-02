import { UserRow } from '@/components/admin/UserRow';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppActive } from '@/hooks/useAppActive';
import { useLive } from '@/components/admin/Live';
import { StackHeader } from '@/components/ui/AppHeader';
import { Input } from '@/components/ui/input';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import {
  adminApi,
  adminKeys,
  useAdminAccess,
  type ActivityPlatform,
  type AdminUserSummary,
  type UserFilter,
} from '@/lib/admin';
import { BUTTON_PRESS_SCALE } from '@/lib/motion';
import useApi from '@/utils/hooks/useApi';
import Feather from '@expo/vector-icons/Feather';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Redirect, router, useLocalSearchParams, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useState, useMemo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

const FILTERS: { value: UserFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'pro', label: 'Active Pro' },
  { value: 'online', label: 'Online' },
  { value: 'today', label: 'Joined today' },
  { value: 'active', label: 'Active this week' },
  { value: 'new', label: 'New this week' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'unverified', label: 'Unverified' },
  { value: 'two_factor', label: '2FA on' },
];

const PLATFORMS = [
  { value: null, label: 'Any' },
  { value: 'web', label: 'Web' },
  { value: 'app', label: 'Android' },
] as const;

const SEARCH_DELAY_MS = 300;

const openUser = (user: AdminUserSummary) =>
  router.push({ pathname: '/admin-user', params: { id: String(user.userid) } });

export default function AdminUsersScreen() {
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  return (
    <UserDirectory
      key={filter}
      initial={FILTERS.find((item) => item.value === filter)?.value ?? 'all'}
    />
  );
}
export function UserDirectory({
  embedded = false,
  bottomClearance,
  initial = 'all',
}: {
  embedded?: boolean;
  bottomClearance?: number;
  initial?: UserFilter;
}) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const api = useApi();
  const { can } = useAdminAccess();
  const canLive = can('dashboard.view');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [platform, setPlatform] = useState<ActivityPlatform | null>(null);
  const [filter, setFilter] = useState<UserFilter>(initial);

  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim().replace(/^@/, '')), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const focused = useIsFocused();
  const foreground = useAppActive();
  const live = useLive();
  const connected = useMemo(
    () =>
      new Map(
        live.isError || !canLive
          ? []
          : live.data?.people.map((person) => [person.userid, person] as const)
      ),
    [live.data, live.isError, canLive]
  );
  const users = useInfiniteQuery({
    refetchInterval: foreground && focused && filter === 'online' ? 15000 : false,
    queryKey: adminKeys.users(q, filter, platform),
    queryFn: ({ pageParam }) => adminApi.users(api, { q, filter, platform, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
    enabled: can('users.view'),
  });

  const list = users.data?.pages.flatMap((page) => page.users) ?? [];
  const total = users.data?.pages[0]?.total;

  const renderItem = useCallback(
    ({ item }: { item: AdminUserSummary }) => (
      <UserRow
        online={connected.get(item.userid)}
        user={item}
        onPress={openUser}
        joined={filter === 'today' || filter === 'new'}
      />
    ),
    [filter, connected]
  );

  if (!can('users.view')) return <Redirect href='/admin' />;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {!embedded && (
        <StackHeader
          title={
            filter === 'pro' ? 'Active memberships' : filter === 'today' ? 'New users' : 'Users'
          }
        />
      )}

      <View style={styles.search}>
        <Input
          variant='filled'
          placeholder={
            can('users.view_private') ? 'Name, username, email or id' : 'Name or username'
          }
          value={text}
          onChangeText={setText}
          autoCapitalize='none'
          autoCorrect={false}
          returnKeyType='search'
          leftIcon={<Feather name='search' size={18} color={colors.mutedForeground} />}
        />
      </View>

      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filters}
        >
          {FILTERS.filter((option) => option.value !== 'online' || can('dashboard.view')).map(
            (option) => {
              const active = option.value === filter;
              return (
                <PressableScale
                  key={option.value}
                  onPress={() => setFilter(option.value)}
                  scaleTo={BUTTON_PRESS_SCALE}
                  accessibilityRole='button'
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.chip,
                    { backgroundColor: active ? colors.primary : colors.raised },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: active ? colors.primaryForeground : colors.foreground },
                    ]}
                  >
                    {option.label}
                  </Text>
                </PressableScale>
              );
            }
          )}
        </ScrollView>
      </View>

      <View style={styles.platforms}>
        <Text style={[styles.platformLabel, { color: colors.mutedForeground }]}>
          Last active on
        </Text>
        {PLATFORMS.map((option) => {
          const selected = option.value === platform;
          return (
            <PressableScale
              key={option.label}
              onPress={() => setPlatform(option.value)}
              scaleTo={BUTTON_PRESS_SCALE}
              accessibilityRole='button'
              accessibilityState={{ selected }}
              accessibilityLabel={
                option.value === null ? 'Any activity platform' : `Last active on ${option.label}`
              }
              style={[styles.chip, { backgroundColor: selected ? colors.primary : colors.raised }]}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: selected ? colors.primaryForeground : colors.foreground },
                ]}
              >
                {option.label}
              </Text>
            </PressableScale>
          );
        })}
      </View>

      <FlatList
        data={list}
        keyExtractor={(user) => String(user.userid)}
        renderItem={renderItem}
        keyboardShouldPersistTaps='handled'
        keyboardDismissMode='on-drag'
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (users.hasNextPage && !users.isFetchingNextPage) void users.fetchNextPage();
        }}
        refreshControl={
          <RefreshControl
            refreshing={users.isRefetching && !users.isFetchingNextPage}
            onRefresh={() => void users.refetch()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        ListHeaderComponent={
          total !== undefined ? (
            <Text style={[styles.count, { color: colors.mutedForeground }]}>
              {total === 1 ? '1 account' : `${total.toLocaleString()} accounts`}
            </Text>
          ) : null
        }
        ListEmptyComponent={
          users.isPending ? (
            <ActivityIndicator color={colors.primary} style={styles.loader} />
          ) : (
            <Text style={[styles.empty, { color: colors.mutedForeground }]}>
              {users.isError ? users.error.message : 'No one matches.'}
            </Text>
          )
        }
        ListFooterComponent={
          users.isFetchingNextPage ? (
            <ActivityIndicator color={colors.primary} style={styles.loader} />
          ) : null
        }
        contentContainerStyle={{ paddingBottom: bottomClearance ?? insets.bottom + 16 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  search: { paddingHorizontal: 16, paddingTop: 8 },
  filters: { gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  platforms: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 6,
  },
  platformLabel: { fontSize: 12, marginRight: 2 },
  chip: { minHeight: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: 'center' },
  chipText: { fontSize: 13.5, fontWeight: '500' },
  count: { fontSize: 12.5, paddingHorizontal: 20, paddingBottom: 4 },
  loader: { paddingVertical: 24 },
  empty: { fontSize: 14, textAlign: 'center', paddingVertical: 32, paddingHorizontal: 20 },
});
