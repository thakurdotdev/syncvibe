import { InfiniteList } from '@/components/admin/InfiniteList';
import { startsDay, TimelineRow } from '@/components/admin/TimelineRow';
import { StackHeader } from '@/components/ui/AppHeader';
import { useTheme } from '@/context/ThemeContext';
import {
  adminApi,
  adminKeys,
  describeActivity,
  useAdminAccess,
  type ActivityItem,
} from '@/lib/admin';
import useApi from '@/utils/hooks/useApi';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

/** What one account did, newest first. Never the content of their messages. */
export default function AdminActivityScreen() {
  const { colors } = useTheme();
  const api = useApi();
  const { can } = useAdminAccess();
  const { id, name } = useLocalSearchParams<{ id?: string; name?: string }>();
  const userid = Number(id);
  const valid = Number.isSafeInteger(userid) && userid > 0;

  const activity = useInfiniteQuery({
    queryKey: adminKeys.activity(userid),
    queryFn: ({ pageParam }) => adminApi.activity(api, userid, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    enabled: valid && can('activity.view'),
  });

  if (!can('activity.view') || !valid) return <Redirect href='/admin' />;

  const items =
    activity.data?.pages.flatMap((page) =>
      page.items.filter((item) => item.type !== 'played' && item.type !== 'liked')
    ) ?? [];

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title={name ? `${name}’s activity` : 'Activity'} />
      <InfiniteList<ActivityItem>
        query={activity}
        items={items}
        keyOf={(item) => `${item.type}-${item.at}-${'id' in item ? item.id : ''}`}
        empty='Nothing recorded yet.'
        renderItem={({ item, index }) => {
          const { icon, title, detail, tone } = describeActivity(item);
          return (
            <TimelineRow
              at={item.at}
              icon={icon}
              title={title}
              detail={detail}
              tone={tone}
              showDay={startsDay(items, index)}
              onPress={
                item.type === 'crash' && can('app.crashes')
                  ? () => router.push({ pathname: '/admin-crash', params: { id: String(item.id) } })
                  : undefined
              }
            />
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
