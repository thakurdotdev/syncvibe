import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { StackHeader } from '@/components/ui/AppHeader';
import { useTheme } from '@/context/ThemeContext';
import { adminApi, adminKeys, crashTitle, formatDateTime, useAdminAccess } from '@/lib/admin';
import useApi from '@/utils/hooks/useApi';
import { useQuery } from '@tanstack/react-query';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

/** One crash report in full, with its trace. */
export default function AdminCrashScreen() {
  const { bottom } = useSafeAreaInsets();
  const { colors } = useTheme();
  const api = useApi();
  const { can } = useAdminAccess();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const crashId = Number(id);
  const valid = Number.isSafeInteger(crashId) && crashId > 0;

  const crash = useQuery({
    queryKey: adminKeys.crash(crashId),
    queryFn: () => adminApi.crash(api, crashId),
    enabled: valid && can('app.crashes'),
  });

  if (!can('app.crashes') || !valid) return <Redirect href='/admin' />;

  const data = crash.data;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title='Crash report' />
      {crash.isPending ? (
        <ActivityIndicator color={colors.primary} style={styles.loader} />
      ) : !data ? (
        <Text style={[styles.error, { color: colors.mutedForeground }]}>
          {crash.error?.message ?? 'Couldn’t load this crash report'}
        </Text>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}
          showsVerticalScrollIndicator={false}
        >
          <SettingsGroup card>
            <SettingsRow icon='alert-triangle' label={crashTitle(data)} detail={data.kind} />
            <SettingsRow
              icon='clock'
              label='Happened'
              detail={formatDateTime(data.happenedAt ?? data.at)}
            />
            <SettingsRow icon='package' label='App version' detail={data.appVersion ?? 'Unknown'} />
            {data.user ? (
              <SettingsRow
                icon='user'
                label={data.user.name}
                detail={`@${data.user.username}`}
                onPress={
                  can('users.view')
                    ? () =>
                        router.push({
                          pathname: '/admin-user',
                          params: { id: String(data.user!.userid) },
                        })
                    : undefined
                }
              />
            ) : null}
          </SettingsGroup>

          {data.description || data.message ? (
            <View style={styles.block}>
              <Text style={[styles.label, { color: colors.mutedForeground }]}>Message</Text>
              <Text
                style={[styles.message, { color: colors.foreground, backgroundColor: colors.card }]}
                selectable
              >
                {[data.description, data.message].filter(Boolean).join('\n\n')}
              </Text>
            </View>
          ) : null}

          {data.trace ? (
            <View style={styles.block}>
              <Text style={[styles.label, { color: colors.mutedForeground }]}>Trace</Text>
              <View style={[styles.traceBox, { backgroundColor: colors.card }]}>
                <Text style={[styles.trace, { color: colors.foreground }]} selectable>
                  {data.trace}
                </Text>
              </View>
            </View>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingTop: 8, gap: 18 },
  loader: { paddingVertical: 40 },
  error: { fontSize: 14, textAlign: 'center', padding: 32 },
  block: { paddingHorizontal: 16, gap: 6 },
  label: { fontSize: 13, fontWeight: '600', paddingHorizontal: 4 },
  message: { fontSize: 14, lineHeight: 20, padding: 14, borderRadius: 16 },
  traceBox: { borderRadius: 16, padding: 14 },
  trace: {
    fontFamily: Platform.select({ android: 'monospace', default: 'Courier' }),
    fontSize: 11.5,
    lineHeight: 16,
  },
});
