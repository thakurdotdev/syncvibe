import { AdminActionSheet } from '@/components/admin/AdminActionSheet';
import { MetricGrid } from '@/components/admin/Overview';
import { liveLabel, useLive } from '@/components/admin/Live';
import { DeleteUserSheet } from '@/components/admin/DeleteUserSheet';
import { ResetProfileSheet } from '@/components/admin/ResetProfileSheet';
import { SuspendSheet } from '@/components/admin/SuspendSheet';
import { Pill } from '@/components/admin/UserRow';
import Avatar from '@/components/chat/Avatar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { StackHeader } from '@/components/ui/AppHeader';
import { useTheme } from '@/context/ThemeContext';
import { useToast } from '@/context/ToastContext';
import {
  adminApi,
  adminKeys,
  platformName,
  signupLabel,
  formatDateTime,
  useAdminAccess,
  type AdminUserDetail,
} from '@/lib/admin';
import {
  formatLastActive,
  loginMethodLabel,
  sessionIcon,
  type DeviceSession,
} from '@/lib/sessions';
import { fonts } from '@/theme/typography';
import useApi from '@/utils/hooks/useApi';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

type Sheet =
  | { type: 'suspend' }
  | { type: 'unsuspend' }
  | { type: 'sign-out' }
  | { type: 'device'; session: DeviceSession }
  | { type: 'reset' }
  | { type: 'delete' };

const PROVIDERS: Record<string, string> = { credential: 'Password', google: 'Google' };

const signInMethods = (user: AdminUserDetail['user']) =>
  [
    ...user.providers.map((provider) => PROVIDERS[provider] ?? provider),
    user.passkeys ? `${user.passkeys} passkey${user.passkeys === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(', ') || 'None';

/** One account in the portal: who they are, what they do, and what can be done about it. */
export default function AdminUserScreen() {
  const { bottom } = useSafeAreaInsets();
  const { colors } = useTheme();
  const { toast } = useToast();
  const api = useApi();
  const queryClient = useQueryClient();
  const { can } = useAdminAccess();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const userid = Number(id);
  const valid = Number.isSafeInteger(userid) && userid > 0;

  const live = useLive(valid);
  const online = !live.isError && live.data?.people.find((person) => person.userid === userid);
  const [showPrivate, setShowPrivate] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  // Bumped on every opening so each sheet mounts fresh, with nothing typed from last time.
  const [sheetKey, setSheetKey] = useState(0);

  const detail = useQuery({
    queryKey: adminKeys.user(userid),
    queryFn: () => adminApi.user(api, userid),
    enabled: valid && can('users.view'),
  });

  if (!can('users.view') || !valid) return <Redirect href='/admin' />;

  const open = (next: Sheet) => {
    setSheetKey((key) => key + 1);
    setSheet(next);
  };
  const close = () => setSheet(null);

  /** Runs an action; on failure shows why and rethrows so the sheet stays open. */
  const act = async (run: () => Promise<unknown>, done: string) => {
    try {
      await run();
      toast(done, { type: 'success' });
      void queryClient.invalidateQueries({ queryKey: adminKeys.all });
    } catch (error) {
      toast((error as Error).message, { type: 'error' });
      throw error;
    }
  };

  const data = detail.data;
  const user = data?.user;
  const canAct = data?.canAct ?? false;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title='Account' />

      {detail.isPending ? (
        <ActivityIndicator color={colors.primary} style={styles.loader} />
      ) : !data || !user ? (
        <Text style={[styles.error, { color: colors.mutedForeground }]}>
          {detail.error?.message ?? 'Couldn’t load this account'}
        </Text>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}
          refreshControl={
            <RefreshControl
              refreshing={detail.isRefetching}
              onRefresh={() => void detail.refetch()}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
        >
          <View style={[styles.identity, { backgroundColor: colors.card }]}>
            <View style={styles.identityRow}>
              <Avatar name={user.name} profilepic={user.profilepic ?? undefined} size='md' />
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={2}>
                  {user.name}
                </Text>
                <Text style={[styles.handle, { color: colors.mutedForeground }]} selectable>
                  @{user.username} · #{user.userid}
                </Text>
                {online && (
                  <Text style={{ color: colors.live, fontWeight: '600', fontSize: 13 }}>
                    {liveLabel(online)}
                  </Text>
                )}
              </View>
            </View>
            <View style={styles.pills}>
              {user.role === 'owner' ? <Pill label='Owner' tone='primary' /> : null}
              {user.suspended ? <Pill label='Suspended' tone='destructive' /> : null}
              <Pill label={user.verified ? 'Email verified' : 'Unverified'} />
              {user.twoFactorEnabled ? <Pill label='2FA on' /> : null}
            </View>
            {user.bio ? (
              <Text style={[styles.bio, { color: colors.foreground }]}>{user.bio}</Text>
            ) : null}
          </View>

          {user.suspension ? (
            <View style={[styles.banner, { backgroundColor: `${colors.destructive}14` }]}>
              <Text style={[styles.bannerTitle, { color: colors.destructive }]}>
                {user.suspension.until
                  ? `Suspended until ${formatDateTime(user.suspension.until)}`
                  : 'Suspended until lifted'}
              </Text>
              {user.suspension.reason ? (
                <Text style={[styles.bannerText, { color: colors.foreground }]}>
                  {user.suspension.reason}
                </Text>
              ) : null}
              <Text style={[styles.bannerMeta, { color: colors.mutedForeground }]}>
                Since {formatDateTime(user.suspension.at)}
              </Text>
            </View>
          ) : null}

          <SettingsGroup title='Account' card>
            <SettingsRow icon='calendar' label='Joined' detail={formatDateTime(user.createdAt)} />
            <SettingsRow icon='log-in' label='Signup' detail={signupLabel(user)} />
            <SettingsRow
              icon='activity'
              label='Last active'
              detail={
                user.lastActiveAt
                  ? `${formatDateTime(user.lastActiveAt)} · ${platformName(user.lastActivePlatform)}`
                  : 'No activity recorded'
              }
            />
            <SettingsRow
              icon='log-in'
              label='Last sign-in'
              detail={user.lastLogin ? formatDateTime(user.lastLogin) : 'Never recorded'}
            />
            <SettingsRow
              icon='key'
              label='Signs in with'
              detail={`${signInMethods(user)}${user.twoFactorEnabled ? ' · 2FA' : ''}`}
            />
            <SettingsRow
              icon='star'
              label='Plan'
              onPress={
                can('billing.manage')
                  ? () =>
                      router.push({ pathname: '/admin-billing', params: { id: String(userid) } })
                  : undefined
              }
              detail={
                data.plan
                  ? `${data.plan.name}${data.plan.expiresAt ? ` · until ${formatDateTime(data.plan.expiresAt)}` : ''}`
                  : 'Free'
              }
            />
          </SettingsGroup>

          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
              Listening and social
            </Text>
            <MetricGrid
              metrics={[
                {
                  label: 'Plays',
                  value: data.stats.plays,
                  detail: data.stats.playsThisWeek + ' this week',
                },
                {
                  label: 'Likes',
                  value: data.stats.likes,
                  detail: data.stats.playlists + ' playlists',
                },
                {
                  label: 'Followers',
                  value: data.stats.followers,
                  detail: 'Following ' + data.stats.following,
                },
                {
                  label: 'Messages sent',
                  value: data.stats.messagesSent,
                  detail: 'Across ' + data.stats.conversations + ' chats',
                },
              ]}
            />
          </View>

          {can('users.view_private') && (
            <SettingsGroup title='Restricted' card>
              <SettingsRow
                icon='lock'
                label='Email and signed-in devices'
                value={showPrivate ? 'Hide' : 'Show'}
                onPress={() => setShowPrivate((value) => !value)}
              />
              {showPrivate && user.email && <SettingsRow icon='mail' label={user.email} />}
            </SettingsGroup>
          )}
          {can('users.view_private') && showPrivate && data.sessions ? (
            <SettingsGroup title={`Signed-in devices · ${data.sessions.length}`} card>
              {data.sessions.length === 0 ? (
                <SettingsRow icon='smartphone' label='Not signed in anywhere' />
              ) : (
                data.sessions.map((session) => (
                  <SettingsRow
                    key={session.id}
                    icon={sessionIcon(session)}
                    label={session.name}
                    detail={
                      [
                        session.detail,
                        loginMethodLabel(session) && `via ${loginMethodLabel(session)}`,
                        formatLastActive(session.lastActiveAt),
                      ]
                        .filter(Boolean)
                        .join(' · ') || undefined
                    }
                    onPress={
                      canAct && can('users.revoke_sessions')
                        ? () => open({ type: 'device', session })
                        : undefined
                    }
                  />
                ))
              )}
            </SettingsGroup>
          ) : null}

          {can('activity.view') || can('audit.view') || can('app.crashes') ? (
            <SettingsGroup title='History' card>
              {can('activity.view') ? (
                <SettingsRow
                  icon='activity'
                  label='Activity'
                  detail='Sign-ins and account events'
                  onPress={() =>
                    router.push({
                      pathname: '/admin-activity',
                      params: { id: String(user.userid), name: user.name },
                    })
                  }
                />
              ) : null}
              {can('audit.view') ? (
                <SettingsRow
                  icon='book-open'
                  label='Admin actions'
                  detail='What admins have done to this account'
                  onPress={() =>
                    router.push({
                      pathname: '/admin-audit',
                      params: { userId: String(user.userid) },
                    })
                  }
                />
              ) : null}
              {can('app.crashes') ? (
                <SettingsRow
                  icon='alert-triangle'
                  label='Crash reports'
                  onPress={() =>
                    router.push({
                      pathname: '/admin-crashes',
                      params: { userId: String(user.userid) },
                    })
                  }
                />
              ) : null}
            </SettingsGroup>
          ) : null}

          {canAct ? (
            <SettingsGroup title='Actions' card>
              {can('users.suspend') ? (
                user.suspended ? (
                  <SettingsRow
                    icon='check-circle'
                    label='Lift suspension'
                    detail='They can sign in again straight away'
                    onPress={() => open({ type: 'unsuspend' })}
                  />
                ) : (
                  <SettingsRow
                    icon='slash'
                    label='Suspend'
                    detail='For a while, or until you lift it'
                    onPress={() => open({ type: 'suspend' })}
                  />
                )
              ) : null}
              {can('users.revoke_sessions') && (data.sessions?.length ?? 1) > 0 ? (
                <SettingsRow
                  icon='log-out'
                  label='Sign out everywhere'
                  detail='They can sign in again'
                  onPress={() => open({ type: 'sign-out' })}
                />
              ) : null}
              {can('users.edit') ? (
                <SettingsRow
                  icon='edit-3'
                  label='Clear profile'
                  detail='Name, username, bio or picture'
                  onPress={() => open({ type: 'reset' })}
                />
              ) : null}
              {can('users.delete') ? (
                <SettingsRow
                  icon='trash-2'
                  label='Delete account'
                  destructive
                  onPress={() => open({ type: 'delete' })}
                />
              ) : null}
            </SettingsGroup>
          ) : (
            <Text style={[styles.note, { color: colors.mutedForeground }]}>
              Your own account and the owner’s can’t be changed here.
            </Text>
          )}
        </ScrollView>
      )}

      {user ? (
        <>
          <SuspendSheet
            key={`suspend-${sheetKey}`}
            isVisible={sheet?.type === 'suspend'}
            onClose={close}
            name={user.name}
            onConfirm={(body) =>
              act(() => adminApi.suspend(api, userid, body), `${user.name} is suspended`)
            }
          />
          <AdminActionSheet
            key={`unsuspend-${sheetKey}`}
            isVisible={sheet?.type === 'unsuspend'}
            onClose={close}
            icon='check-circle'
            title='Lift the suspension?'
            description={`${user.name} can sign in again straight away.`}
            confirmLabel='Lift suspension'
            onConfirm={(reason) =>
              act(() => adminApi.unsuspend(api, userid, reason), 'Suspension lifted')
            }
          />
          <AdminActionSheet
            key={`sign-out-${sheetKey}`}
            isVisible={sheet?.type === 'sign-out'}
            onClose={close}
            icon='log-out'
            destructive
            title='Sign out everywhere?'
            description={`Every device ${user.name} is signed in on is signed out. They can sign in again.`}
            confirmLabel='Sign out everywhere'
            onConfirm={(reason) =>
              act(
                () => adminApi.signOutEverywhere(api, userid, reason),
                'Signed out of every device'
              )
            }
          />
          <AdminActionSheet
            key={`device-${sheetKey}`}
            isVisible={sheet?.type === 'device'}
            onClose={close}
            icon={sheet?.type === 'device' ? sessionIcon(sheet.session) : 'smartphone'}
            destructive
            title={
              sheet?.type === 'device' ? `Sign out ${sheet.session.name}?` : 'Sign out device?'
            }
            description={
              sheet?.type === 'device'
                ? [sheet.session.detail, `signed in ${formatDateTime(sheet.session.createdAt)}`]
                    .filter(Boolean)
                    .join(' · ')
                : undefined
            }
            confirmLabel='Sign out this device'
            onConfirm={(reason) =>
              sheet?.type === 'device'
                ? act(
                    () => adminApi.signOutDevice(api, userid, sheet.session.id, reason),
                    'Device signed out'
                  )
                : Promise.resolve()
            }
          />
          <ResetProfileSheet
            key={`reset-${sheetKey}`}
            isVisible={sheet?.type === 'reset'}
            onClose={close}
            name={user.name}
            onConfirm={(fields, reason) =>
              act(() => adminApi.resetProfile(api, userid, fields, reason), 'Profile cleared')
            }
          />
          <DeleteUserSheet
            key={`delete-${sheetKey}`}
            isVisible={sheet?.type === 'delete'}
            onClose={close}
            username={user.username}
            onConfirm={async (body) => {
              await act(() => adminApi.deleteUser(api, userid, body), 'Account deleted');
              queryClient.removeQueries({ queryKey: adminKeys.user(userid) });
              router.back();
            }}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingTop: 8, gap: 18 },
  loader: { paddingVertical: 40 },
  error: { fontSize: 14, textAlign: 'center', padding: 32 },
  identity: { marginHorizontal: 16, borderRadius: 16, padding: 16, gap: 6 },
  identityRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: {
    fontFamily: fonts.display,
    fontSize: 24,
    letterSpacing: -0.4,
  },
  handle: { fontSize: 14 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  bio: { fontSize: 14, lineHeight: 20, marginTop: 4 },
  banner: { marginHorizontal: 16, borderRadius: 18, padding: 16, gap: 4 },
  bannerTitle: { fontSize: 15, fontWeight: '600' },
  bannerText: { fontSize: 14, lineHeight: 20 },
  bannerMeta: { fontSize: 12.5 },
  section: { gap: 4 },
  sectionTitle: { fontSize: 13, fontWeight: '600', paddingHorizontal: 20, marginBottom: 4 },
  note: { fontSize: 13, textAlign: 'center', paddingHorizontal: 24 },
});
