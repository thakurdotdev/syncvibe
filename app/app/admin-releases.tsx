import { AdminActionSheet } from '@/components/admin/AdminActionSheet';
import { StackHeader } from '@/components/ui/AppHeader';
import { Button } from '@/components/ui/button';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import {
  adminApi,
  adminKeys,
  formatDateTime,
  useAdminAccess,
  type AndroidRelease,
} from '@/lib/admin';
import { formatBytes } from '@/lib/attachments';
import { fonts } from '@/theme/typography';
import useApi from '@/utils/hooks/useApi';
import Feather from '@expo/vector-icons/Feather';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const batchLimit = 1000;
const countLabel = (n: number) => n + ' release' + (n === 1 ? '' : 's');

export default function AdminReleasesScreen() {
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const api = useApi();
  const client = useQueryClient();
  const allowed = useAdminAccess().can('app.releases');
  const query = useQuery({
    queryKey: adminKeys.releases,
    queryFn: () => adminApi.releases(api),
    enabled: allowed,
  });
  const [ids, setIds] = useState<number[]>([]);
  const [review, setReview] = useState<AndroidRelease[] | null>(null);
  const releases = query.data?.releases ?? [];
  const older = releases.filter((item) => !item.latest);
  const selectedIds = new Set(ids);
  const selected = older.filter((item) => selectedIds.has(item.id));
  const all = selected.length === Math.min(batchLimit, older.length);
  const remove = useMutation({
    mutationFn: ({ items, reason }: { items: AndroidRelease[]; reason: string }) =>
      adminApi.deleteReleases(
        api,
        items.map((item) => item.id),
        reason
      ),
    onSuccess: ({ deleted, failed }) => {
      setIds(failed);
      client.setQueryData<{ releases: AndroidRelease[] }>(
        adminKeys.releases,
        (old) => old && { releases: old.releases.filter((row) => !deleted.includes(row.id)) }
      );
      void client.invalidateQueries({ queryKey: adminKeys.audit() });
      void client.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      toast(
        failed.length
          ? `Deleted ${deleted.length}. ${failed.length} still selected for retry.`
          : 'Deleted ' + countLabel(deleted.length),
        { type: failed.length ? 'info' : 'success' }
      );
    },
    onError: (error) => toast(error.message, { type: 'error' }),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: adminKeys.releases });
    },
  });
  if (!allowed) return <Redirect href='/admin' />;
  const toggle = (id: number) =>
    setIds((old) => (old.includes(id) ? old.filter((value) => value !== id) : [...old, id]));
  const bytes = selected.reduce((sum, item) => sum + (item.managed ? (item.fileSize ?? 0) : 0), 0);
  const size = bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1) + ' GB' : formatBytes(bytes);
  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title='Android releases' />
      {older.length > 0 && (
        <View style={styles.tools}>
          <Text style={[styles.meta, { color: colors.mutedForeground }]}>
            {selected.length ? selected.length + ' selected' : countLabel(releases.length)}
          </Text>
          <Button
            size='sm'
            variant='ghost'
            disabled={remove.isPending}
            onPress={() => setIds(all ? [] : older.slice(0, batchLimit).map((item) => item.id))}
            title={
              all
                ? 'Clear selection'
                : older.length > batchLimit
                  ? 'Select ' + batchLimit.toLocaleString()
                  : 'Select all'
            }
          />
        </View>
      )}
      <FlatList
        data={releases}
        keyExtractor={(item) => String(item.id)}
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
        contentContainerStyle={{ paddingBottom: bottom + 16 }}
        ListEmptyComponent={
          query.isPending ? (
            <ActivityIndicator style={styles.empty} />
          ) : (
            <View style={styles.empty}>
              <Text style={{ color: colors.mutedForeground }}>
                {query.error?.message ?? 'No Android releases yet.'}
              </Text>
              {query.isError && (
                <Button title='Retry' variant='ghost' onPress={() => void query.refetch()} />
              )}
            </View>
          )
        }
        renderItem={({ item }) => {
          const checked = selectedIds.has(item.id) && !item.latest;
          const disabled =
            item.latest || remove.isPending || (!checked && selected.length >= batchLimit);
          const detail = [
            formatDateTime(item.createdAt),
            item.fileSize ? formatBytes(item.fileSize) : null,
            !item.managed ? 'Listing only' : null,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <PressableScale
              disabled={disabled}
              accessibilityRole={item.latest ? 'text' : 'checkbox'}
              accessibilityState={{ checked, disabled }}
              accessibilityLabel={[
                'Version ' + item.version,
                item.latest ? 'Latest, protected' : null,
                item.critical ? 'Critical' : null,
                detail,
              ]
                .filter(Boolean)
                .join(', ')}
              onPress={() => toggle(item.id)}
              style={[
                styles.row,
                {
                  borderColor: colors.hairline,
                  backgroundColor: checked ? colors.raised : colors.background,
                },
              ]}
            >
              <View style={styles.root}>
                <View style={styles.titleLine}>
                  <Text style={[styles.name, { color: colors.foreground }]}>v{item.version}</Text>
                  {item.latest && (
                    <Text
                      style={[
                        styles.badge,
                        { backgroundColor: colors.raised, color: colors.foreground },
                      ]}
                    >
                      Latest
                    </Text>
                  )}
                  {item.critical && <Text style={{ color: colors.destructive }}>Critical</Text>}
                </View>
                <Text style={[styles.meta, { color: colors.mutedForeground }]}>{detail}</Text>
              </View>
              <Feather
                name={item.latest ? 'lock' : checked ? 'check-circle' : 'circle'}
                size={item.latest ? 18 : 22}
                color={checked ? colors.primary : colors.mutedForeground}
              />
            </PressableScale>
          );
        }}
      />
      {!!selected.length && (
        <View style={[styles.bar, { paddingBottom: bottom + 12, borderColor: colors.hairline }]}>
          <Button
            variant='destructive'
            disabled={remove.isPending}
            title={'Delete ' + countLabel(selected.length) + (bytes ? ' · ' + size : '')}
            onPress={() => setReview(selected)}
          />
        </View>
      )}
      {review && (
        <AdminActionSheet
          isVisible
          icon='trash-2'
          destructive
          title={'Delete ' + countLabel(review.length) + '?'}
          description={
            'This permanently removes the selected listings and their managed APKs. Installed apps won’t be removed.' +
            (review.some((item) => !item.managed) ? ' External files stay where they are.' : '')
          }
          confirmLabel='Delete permanently'
          onClose={() => {
            if (!remove.isPending) setReview(null);
          }}
          onConfirm={async (reason) => {
            await remove.mutateAsync({ items: review, reason });
            setReview(null);
          }}
        >
          <ScrollView nestedScrollEnabled style={styles.versions}>
            <Text style={{ color: colors.foreground }}>
              {review.map((item) => 'v' + item.version).join(', ')}
            </Text>
          </ScrollView>
        </AdminActionSheet>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  versions: { maxHeight: 96, flexGrow: 0 },
  root: { flex: 1 },
  tools: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 20,
    paddingRight: 6,
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  name: { fontFamily: fonts.displaySemibold, fontSize: 17 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    fontSize: 12,
    fontWeight: '600',
  },
  meta: { fontSize: 13, lineHeight: 20, marginTop: 3 },
  empty: { alignItems: 'center', padding: 28 },
  bar: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 12 },
});
