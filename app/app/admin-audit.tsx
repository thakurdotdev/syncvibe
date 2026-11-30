import { InfiniteList } from '@/components/admin/InfiniteList';
import { startsDay, TimelineRow } from '@/components/admin/TimelineRow';
import { StackHeader } from '@/components/ui/AppHeader';
import { useTheme } from '@/context/ThemeContext';
import {
  adminApi,
  adminKeys,
  auditAction,
  formatDateTime,
  useAdminAccess,
  type AuditEntry,
} from '@/lib/admin';
import useApi from '@/utils/hooks/useApi';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

/** The extra facts worth a line: how long a suspension was, which fields were cleared. */
const detailsLine = (entry: AuditEntry) => {
  const details = entry.details ?? {};
  if (entry.action === 'user.suspend') {
    return details.until ? `Until ${formatDateTime(String(details.until))}` : 'Until lifted';
  }
  if (entry.action === 'user.reset_profile' && Array.isArray(details.fields)) {
    return `Cleared ${details.fields.join(', ')}`;
  }
  if (entry.action === 'user.revoke_sessions' && typeof details.signedOut === 'number') {
    return `${details.signedOut} device${details.signedOut === 1 ? '' : 's'} signed out`;
  }
  return null;
};

/** Every action taken from the portal, newest first; one account's with `userId`. */
export default function AdminAuditScreen() {
  const { colors } = useTheme();
  const api = useApi();
  const { can } = useAdminAccess();
  const { userId } = useLocalSearchParams<{ userId?: string }>();
  const forUser = userId ? Number(userId) : undefined;

  const audit = useInfiniteQuery({
    queryKey: adminKeys.audit(forUser),
    queryFn: ({ pageParam }) => adminApi.audit(api, { before: pageParam, userId: forUser }),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    enabled: can('audit.view'),
  });

  if (!can('audit.view')) return <Redirect href='/admin' />;

  const entries = audit.data?.pages.flatMap((page) => page.entries) ?? [];

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title={forUser ? 'Admin actions' : 'Audit log'} />
      <InfiniteList<AuditEntry>
        query={audit}
        items={entries}
        keyOf={(entry) => String(entry.id)}
        empty='No actions yet.'
        renderItem={({ item, index }) => {
          const { label, icon } = auditAction(item.action);
          const target = item.target.label ?? `#${item.target.userid}`;
          const deleted = item.action === 'user.delete';
          return (
            <TimelineRow
              at={item.at}
              icon={icon}
              tone={deleted ? 'destructive' : undefined}
              title={forUser ? label : `${label} · ${target}`}
              detail={[item.reason, detailsLine(item)].filter(Boolean).join(' — ')}
              meta={item.actor ? `by ${item.actor.name}` : null}
              showDay={startsDay(entries, index)}
              onPress={
                !forUser && !deleted && item.target.userid && can('users.view')
                  ? () =>
                      router.push({
                        pathname: '/admin-user',
                        params: { id: String(item.target.userid) },
                      })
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
