import { InfiniteList } from '@/components/admin/InfiniteList';
import { StackHeader } from '@/components/ui/AppHeader';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/Segmented';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import { adminApi, adminKeys, useAdminAccess, type FeedbackItem } from '@/lib/admin';
import useApi from '@/utils/hooks/useApi';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

export default function AdminFeedbackScreen() {
  const { colors } = useTheme();
  const api = useApi();
  const client = useQueryClient();
  const allowed = useAdminAccess().can('feedback.manage');
  const [filter, setFilter] = useState<'new' | 'reviewed' | 'priority'>('new');
  const [expanded, setExpanded] = useState<number | null>(null);
  const query = useInfiniteQuery({
    queryKey: [...adminKeys.feedback, filter],
    queryFn: ({ pageParam }) =>
      adminApi.feedback(api, filter === 'reviewed', pageParam, filter === 'priority'),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    enabled: allowed,
  });
  const change = useMutation({
    mutationFn: (item: FeedbackItem) => adminApi.reviewFeedback(api, item.id, !item.reviewed),
    onSuccess: () => client.invalidateQueries({ queryKey: adminKeys.feedback }),
    onError: (error) => toast(error.message, { type: 'error' }),
  });
  if (!allowed) return <Redirect href='/admin' />;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StackHeader title='Feedback inbox' />
      <View style={styles.filters}>
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'new', label: 'New' },
            { value: 'priority', label: 'Priority' },
            { value: 'reviewed', label: 'Reviewed' },
          ]}
        />
      </View>
      <InfiniteList<FeedbackItem>
        query={query}
        items={query.data?.pages.flatMap((page) => page.items) ?? []}
        keyOf={(item) => String(item.id)}
        empty={
          filter === 'priority'
            ? 'No open priority requests.'
            : filter === 'new'
              ? 'No new feedback.'
              : 'No reviewed feedback yet.'
        }
        renderItem={({ item }) => (
          <View style={[styles.row, { borderColor: colors.hairline }]}>
            <Text style={[styles.title, { color: colors.foreground }]}>
              {item.supportUserId
                ? 'Pro support'
                : item.kind === 'bug'
                  ? 'Bug report'
                  : 'Suggestion'}{' '}
              #{item.id}
            </Text>
            <Text style={{ color: colors.mutedForeground }}>
              {new Date(item.createdAt).toLocaleString()} · v{item.appVersion}
            </Text>
            {item.contact && (
              <Text selectable style={{ color: colors.foreground }}>
                {item.contact.email}
              </Text>
            )}
            <Text selectable style={[styles.message, { color: colors.foreground }]}>
              {item.message}
            </Text>
            {item.details && (
              <>
                <Button
                  variant='ghost'
                  size='sm'
                  style={{ alignSelf: 'flex-start' }}
                  title={expanded === item.id ? 'Hide details' : 'Show technical details'}
                  onPress={() => setExpanded(expanded === item.id ? null : item.id)}
                />
                {expanded === item.id &&
                  [
                    ['Recent activity before reporting', item.details.recent],
                    ['Player when reporting', item.details.playback],
                    ['Connection', item.details.network],
                    ['Display', item.details.display],
                    ['Device', item.details.device],
                  ].map(([label, value]) =>
                    value ? (
                      <View key={label}>
                        <Text style={{ color: colors.mutedForeground }}>{label}</Text>
                        <Text selectable style={[styles.message, { color: colors.foreground }]}>
                          {value}
                        </Text>
                      </View>
                    ) : null
                  )}
              </>
            )}
            <Button
              variant='secondary'
              size='sm'
              style={{ alignSelf: 'flex-start' }}
              title={item.reviewed ? 'Move back to new' : 'Mark reviewed'}
              isLoading={change.isPending && change.variables.id === item.id}
              disabled={change.isPending}
              onPress={() => change.mutate(item)}
            />
          </View>
        )}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  filters: { padding: 16 },
  row: {
    marginHorizontal: 20,
    paddingVertical: 18,
    gap: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontWeight: '600', fontSize: 16 },
  message: { fontSize: 15, lineHeight: 22, marginVertical: 8 },
});
