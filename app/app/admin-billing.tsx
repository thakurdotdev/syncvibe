import { useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View, StyleSheet } from 'react-native';
import { router, Redirect, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import { adminApi, adminKeys, useAdminAccess } from '@/lib/admin';
import { api } from '@/utils/hooks/useApi';
import { StackHeader } from '@/components/ui/AppHeader';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ConfirmSheet } from '@/components/ui/ConfirmSheet';
import { DECK_CLEARANCE } from '@/components/music/UnifiedBottomDeck';

type Config = {
  mode: 'test' | 'live';
  amount: number;
  enabled: boolean;
  revision: number;
  liveConfigured: boolean;
  members: number;
  liveTotal: number;
  testCount: number;
};
type Action = {
  title: string;
  description: string;
  body: Record<string, unknown>;
  revision: number;
  danger?: boolean;
};
const endpoint = '/api/admin/billing';
export default function AdminBilling() {
  const { can } = useAdminAccess();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const userid = Number(id);
  const allowed = can('billing.manage');
  const { colors: c } = useTheme();
  const client = useQueryClient();
  const config = useQuery({
    queryKey: ['admin', 'billing'],
    queryFn: async () => (await api.get<Config>(endpoint)).data,
    enabled: allowed,
  });
  const person = useQuery({
    queryKey: adminKeys.user(userid),
    queryFn: () => adminApi.user(api, userid),
    enabled: allowed && !!userid,
  });
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [price, setPrice] = useState('');
  const [days, setDays] = useState('30');
  const data = config.data;
  if (!allowed) return <Redirect href='/admin' />;
  const live = data?.mode === 'live';
  const member = person.data?.plan?.code === 'PRO';
  const otherMode = member && person.data?.plan?.mode !== data?.mode;
  const account = person.data?.user.username;
  const save = async () => {
    if (!data || !action || busy) return;
    setBusy(true);
    try {
      await api.post(endpoint, { ...action.body, revision: action.revision });
      setPrice('');
      toast('Billing updated', { type: 'success' });
      for (const queryKey of [['admin'], ['membership'], ['extras']])
        void client.invalidateQueries({ queryKey });
    } catch (error) {
      const message = isAxiosError(error) ? error.response?.data?.message : null;
      toast(typeof message === 'string' ? message : 'Could not save billing changes.', {
        type: 'error',
      });
      void config.refetch();
    } finally {
      setBusy(false);
    }
  };
  const note = { color: c.mutedForeground, lineHeight: 20 };
  const plan = (amount: number, enabled: boolean, revision: number) =>
    setAction({
      title: enabled ? 'Update annual plan?' : 'Pause new purchases?',
      description: enabled
        ? `New annual checkouts will cost ₹${amount / 100}. Existing memberships keep their expiry dates.`
        : 'Existing members keep access. Open orders may still complete.',
      body: { action: 'plan', amount, enabled },
      revision,
    });
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <StackHeader title={userid ? 'Manage membership' : 'Billing'} />
      <ScrollView keyboardShouldPersistTaps='handled' contentContainerStyle={styles.page}>
        {config.isError || (!!userid && person.isError) ? (
          <Button
            title='Retry'
            onPress={() => {
              void config.refetch();
              if (userid) void person.refetch();
            }}
          />
        ) : !data || (!!userid && !person.data) ? (
          <ActivityIndicator color={c.primary} />
        ) : userid ? (
          <SettingsGroup title={live || otherMode ? 'Live membership' : 'Test membership'} card>
            <SettingsRow
              icon='user'
              label={'@' + account}
              detail={
                member
                  ? 'Pro · ' +
                    (person.data?.plan?.expiresAt
                      ? new Date(person.data.plan.expiresAt).toLocaleDateString()
                      : 'No expiry')
                  : 'Free'
              }
            />
            {otherMode ? (
              <Text style={[note, { padding: 16 }]}>
                Switch to live mode to manage this paid membership.
              </Text>
            ) : (
              <View style={styles.form}>
                <Input
                  keyboardType='number-pad'
                  value={days}
                  onChangeText={setDays}
                  labelText='Days of Pro access'
                  maxLength={4}
                />
                <Button
                  title={member ? 'Extend membership' : 'Grant Pro'}
                  disabled={busy || !/^\d+$/.test(days) || Number(days) < 1 || Number(days) > 3650}
                  onPress={() =>
                    setAction({
                      title: 'Add Pro access?',
                      description: `Add ${days} days for @${account} in ${data.mode} mode. No charge will be made.`,
                      body: { action: 'extend', userid, days: Number(days) },
                      revision: data.revision,
                    })
                  }
                />
                {member && (
                  <Button
                    variant='outline'
                    title='End membership'
                    disabled={busy}
                    onPress={() =>
                      setAction({
                        title: 'End Pro access?',
                        description: `@${account} will lose Pro immediately. This does not issue a refund.`,
                        body: { action: 'revoke', userid },
                        revision: data.revision,
                        danger: true,
                      })
                    }
                  />
                )}
              </View>
            )}
          </SettingsGroup>
        ) : (
          <>
            <SettingsGroup title='Razorpay' card>
              <SettingsRow
                icon='credit-card'
                label={live ? 'Live payments' : 'Test mode'}
                detail={live ? 'Customers are charged real money.' : 'No real money is charged.'}
              />
              <SettingsRow
                icon='activity'
                label='Live payments captured'
                value={'₹' + (data.liveTotal / 100).toLocaleString('en-IN')}
              />
              <SettingsRow icon='layers' label='Test payments' value={String(data.testCount)} />
              {(live || data.liveConfigured) && (
                <SettingsRow
                  icon='repeat'
                  label={live ? 'Switch to test mode' : 'Enable live payments'}
                  onPress={() =>
                    setAction({
                      title: live ? 'Switch to test mode?' : 'Start charging real money?',
                      description: live
                        ? 'New checkouts will use test payments.'
                        : 'Live checkouts will charge customers. Test memberships do not carry over. Confirm your live webhook is configured.',
                      danger: !live,
                      body: {
                        action: 'mode',
                        mode: live ? 'test' : 'live',
                        confirm: live ? '' : 'LIVE',
                      },
                      revision: data.revision,
                    })
                  }
                />
              )}
            </SettingsGroup>
            <SettingsGroup title='Pro · Annual plan' card>
              <SettingsRow
                icon='users'
                label='Active memberships'
                value={String(data.members)}
                detail={
                  live ? 'View active live Pro memberships' : 'View active test Pro memberships'
                }
                detailLines={2}
                onPress={() => router.push({ pathname: '/admin-users', params: { filter: 'pro' } })}
              />
              <SettingsRow
                icon='shopping-bag'
                label={data.enabled ? 'Pause new purchases' : 'Resume purchases'}
                detail={data.enabled ? 'Purchases enabled' : 'Purchases paused'}
                onPress={() => plan(data.amount, !data.enabled, data.revision)}
              />
              <View style={styles.form}>
                <Input
                  keyboardType='number-pad'
                  labelText={`Annual price · currently ₹${data.amount / 100}`}
                  placeholder={String(data.amount / 100)}
                  value={price}
                  onChangeText={setPrice}
                  maxLength={6}
                />
                <Button
                  title='Save price'
                  disabled={
                    busy ||
                    !/^\d+$/.test(price) ||
                    Number(price) < 1 ||
                    Number(price) > 100000 ||
                    Number(price) * 100 === data.amount
                  }
                  onPress={() => plan(Number(price) * 100, data.enabled, data.revision)}
                />
              </View>
            </SettingsGroup>
          </>
        )}
      </ScrollView>
      <ConfirmSheet
        isVisible={!!action}
        onClose={() => setAction(null)}
        onConfirm={save}
        icon='credit-card'
        title={action?.title ?? ''}
        description={action?.description}
        confirmLabel='Confirm'
        destructive={action?.danger}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  page: { gap: 18, paddingTop: 16, paddingBottom: DECK_CLEARANCE },
  form: { padding: 16, gap: 12 },
});
