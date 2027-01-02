import { isAxiosError } from 'axios';
import { checkoutMarker, recoveryState, type PaymentStatus } from '@/lib/paymentRecovery';
import { PaymentHistory, type PaymentRecord } from '@/components/profile/PaymentHistory';
import { PaymentSuccess } from '@/components/profile/PaymentSuccess';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { EASE_OUT } from '@/lib/motion';
import { ProSleeve } from '@/components/profile/ProSleeve';
import { proArtwork } from '@/theme/color';
import { DECK_CLEARANCE } from '@/components/music/UnifiedBottomDeck';
import { StackHeader } from '@/components/ui/AppHeader';
import { Button } from '@/components/ui/button';
import { useChat } from '@/context/SocketContext';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { api } from '@/utils/hooks/useApi';
import Feather from '@expo/vector-icons/Feather';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { requireOptionalNativeModule } from 'expo';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, ScrollView, StyleSheet, Text, View } from 'react-native';

const checkout = requireOptionalNativeModule<{
  open(options: string): Promise<'submitted' | 'cancelled' | 'failed' | 'unknown'>;
}>('SyncVibeCheckout');
type Offer = { mode: 'test' | 'live'; amount: number; enabled: boolean };
const benefits = [
  ['users', 'Room for 10', 'Listen together with up to 10 people.'],
  ['list', 'A longer queue', 'Line up 50 songs instead of 3.'],
  ['message-circle', 'Room chat', 'Chat while you listen together.'],
  ['star', 'Your profile, your style', 'Unlock titles, themes, animated photos and a Pro badge.'],
  ['headphones', 'Priority support', 'Send requests directly from your profile.'],
] as const;
type Membership = {
  offer?: Offer;
  purchase?: Pick<Offer, 'mode' | 'amount'>;
  paymentid?: number;
  plan: { code: string };
  expiresAt?: string;
};
type Order = {
  mode: Offer['mode'];
  paymentId: number;
  orderId: string;
  key: string;
  amount: number;
  currency: string;
};

export default function Plans() {
  const { user } = useUser();
  return user ? (
    <MembershipScreen key={user.userid} id={user.userid} email={user.email} name={user.name} />
  ) : null;
}

function MembershipScreen({ id, email, name }: { id: number; email: string; name: string }) {
  const { colors: c, theme } = useTheme();
  const accent = proArtwork[theme];
  const client = useQueryClient();
  const { socket } = useChat();
  const storageKey = '@pro-checkout:' + id;
  const [celebrate, setCelebrate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [checkingUntil, setCheckingUntil] = useState(() => Date.now() + 45000);
  const locked = useRef(false);
  const mounted = useRef(true);
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['membership', id],
    retry: 1,
    refetchOnMount: 'always',
    queryFn: async () => {
      let membership = (await api.get<Membership>('/api/entitlement')).data;
      const marker = await AsyncStorage.getItem(storageKey).catch(() => null);
      const attempt = checkoutMarker(marker);
      let status: PaymentStatus | undefined;
      let unavailable = false;
      // The entitlement is authoritative even when the recovery endpoint isn't reachable.
      if (attempt && membership.plan.code !== 'PRO') {
        try {
          const { data: result } = await api.post<{
            paymentId: number;
            status: PaymentStatus;
            mode?: Offer['mode'];
          }>(`/api/payments/${attempt.paymentId}/status`);
          if (
            result.paymentId !== attempt.paymentId ||
            !['OPEN', 'PAID', 'FAILED', 'PENDING'].includes(result.status)
          )
            throw new Error('Unexpected payment status');
          if (!result.mode || !membership.offer || result.mode === membership.offer.mode) {
            status = recoveryState(result.status, attempt.started, Date.now());
            if (status === 'PAID')
              membership = (await api.get<Membership>('/api/entitlement')).data;
          }
        } catch {
          unavailable = true;
        }
      }
      const active = membership.plan.code === 'PRO';
      return {
        active,
        expiresAt: membership.expiresAt,
        marker,
        status,
        offer: membership.offer,
        purchase: membership.purchase,
        unavailable,
        pending: !active && (unavailable || status === 'PENDING'),
        confirmed: active && !!attempt && membership.paymentid === attempt.paymentId,
      };
    },
    refetchInterval: (query) =>
      query.state.data?.pending && Date.now() < checkingUntil ? 3000 : false,
  });
  const history = useQuery({
    queryKey: ['payment-history', id],
    retry: 1,
    refetchOnMount: 'always',
    queryFn: async () => (await api.get<PaymentRecord[]>('/api/payments/history')).data,
  });
  const refetchHistory = history.refetch;
  useEffect(() => {
    mounted.current = true;
    const refreshPayment = () => {
      setCheckingUntil(Date.now() + 45000);
      void refetch();
      void refetchHistory();
    };
    socket?.on('membership-changed', refreshPayment);
    socket?.on('payment-success', refreshPayment);
    socket?.on('payment-failed', refreshPayment);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshPayment();
    });
    return () => {
      mounted.current = false;
      socket?.off('membership-changed', refreshPayment);
      socket?.off('payment-success', refreshPayment);
      socket?.off('payment-failed', refreshPayment);
      sub.remove();
    };
  }, [refetch, refetchHistory, socket]);
  useEffect(() => {
    if (data) void client.invalidateQueries({ queryKey: ['extras', id] });
  }, [client, id, data]);

  // Match the server entitlement to this checkout, including after an app restart.
  useEffect(() => {
    if (!data?.marker || data.pending || busy || isFetching || isError) return;
    let current = true;
    void AsyncStorage.getItem(storageKey)
      .then((marker) => {
        if (!current || locked.current || !marker || marker !== data.marker) return;
        if (data.confirmed) setCelebrate(true);
        if (!data.active && data.status === 'PAID')
          setNotice('Your previous payment was recorded. Check your membership before renewing.');
        if (!data.active && data.status === 'FAILED')
          setNotice('Payment failed. Try again with another payment method.');
        if (!data.active && data.status === 'OPEN' && !marker.startsWith('closed:'))
          setNotice('Checkout was interrupted. You can resume the same order.');
        return AsyncStorage.removeItem(storageKey);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [busy, data, isFetching, isError, storageKey]);

  const offer = data?.offer;
  const price = (offer?.amount ?? 0) / 100;
  async function pay() {
    if (!offer?.enabled || locked.current || !checkout || !data || data.active || data.pending)
      return;
    locked.current = true;
    setBusy(true);
    setNotice('');
    let opened = false;
    try {
      const { data: order } = await api.post<Order>('/api/payments/create', {
        mode: offer.mode,
        amount: offer.amount,
      });
      if (!mounted.current) return;
      if (
        order.mode !== offer.mode ||
        !order.paymentId ||
        !order.key ||
        !order.orderId ||
        order.amount !== price * 100 ||
        order.currency !== 'INR'
      ) {
        setNotice('We couldn’t confirm this price. No payment was started.');
        return;
      }
      // Remember an interrupted UPI handoff without storing payment credentials.
      await AsyncStorage.setItem(storageKey, Date.now() + ':' + order.paymentId);
      if (!mounted.current) {
        await AsyncStorage.removeItem(storageKey);
        return;
      }
      const result = await checkout
        .open(
          JSON.stringify({
            key: order.key,
            order_id: order.orderId,
            amount: order.amount,
            currency: order.currency,
            name: 'SyncVibe',
            description: 'One year of SyncVibe Pro',
            prefill: { name, email },
            theme: { color: c.primary },
          })
        )
        .catch(async (error: unknown) => {
          await AsyncStorage.removeItem(storageKey);
          throw error;
        });
      opened = true;
      if (result === 'cancelled' || result === 'failed') {
        await AsyncStorage.setItem(storageKey, 'closed:' + order.paymentId);
        setNotice(
          result === 'cancelled'
            ? 'Checkout cancelled.'
            : 'Payment didn’t go through. Check your payment method and try again.'
        );
      } else {
        setCheckingUntil(Date.now() + 45000);
      }
    } catch (error) {
      const conflict =
        isAxiosError(error) && error.response?.status === 409 ? error.response.data : null;
      if (conflict && Number.isSafeInteger(conflict.paymentId)) {
        await AsyncStorage.setItem(storageKey, Date.now() + ':' + conflict.paymentId).catch(() =>
          setNotice('Payment is being checked. Please don’t pay again.')
        );
        setCheckingUntil(Date.now() + 45000);
      } else {
        setNotice(
          opened
            ? 'Check your payment status before trying again.'
            : 'Couldn’t open checkout. Check your connection and try again.'
        );
      }
    } finally {
      await Promise.all([refetch(), refetchHistory()]);
      locked.current = false;
      setBusy(false);
    }
  }
  const active = data?.active;
  const muted = { color: c.mutedForeground };
  const ink = { color: c.foreground };
  const status = active
    ? data.expiresAt
      ? 'Active until ' +
        new Date(data.expiresAt).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
      : 'Your membership is active'
    : 'One payment · No automatic renewal';
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      {celebrate && active && (
        <PaymentSuccess
          status={status}
          test={data.purchase?.mode !== 'live'}
          price={(data.purchase?.amount ?? offer?.amount ?? 29900) / 100}
          onDone={() => setCelebrate(false)}
        />
      )}
      <StackHeader title='SyncVibe Pro' />
      <ScrollView contentContainerStyle={styles.page}>
        <ProSleeve active={!!active} />
        <Animated.View
          entering={FadeInDown.duration(280).easing(EASE_OUT)}
          style={[styles.plan, { backgroundColor: c.card, borderColor: c.hairline }]}
        >
          <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
            <Text style={[styles.heading, ink]}>Annual plan</Text>
            {!active && offer && (
              <Text style={[styles.price, ink]}>
                ₹{price}
                <Text style={[styles.year, muted]}> / year</Text>
              </Text>
            )}
          </View>
          <Text style={[styles.detail, muted]}>{status}</Text>
          {(active ? data.purchase?.mode === 'test' : offer?.mode === 'test') && (
            <Text style={[styles.detail, ink]}>Test mode · No money is charged</Text>
          )}
          <View accessibilityLiveRegion='polite' style={{ marginTop: 10 }}>
            {(isError && !active) || !data ? (
              <Button
                title='Retry membership check'
                isLoading={isFetching}
                onPress={() => void refetch()}
              />
            ) : active ? (
              <Button title='Done' onPress={() => router.back()} />
            ) : data.pending && !busy ? (
              <View style={{ gap: 12 }}>
                <Text style={[styles.center, ink]}>
                  {data.unavailable
                    ? 'Payment status is temporarily unavailable. Check again before paying.'
                    : 'Waiting for confirmation. You can leave this screen and check back later.'}
                </Text>
                <Button
                  title='Check payment status'
                  isLoading={isFetching}
                  onPress={() => void refetch()}
                />
              </View>
            ) : !offer?.enabled ? (
              <Text style={[styles.center, ink]}>New purchases are unavailable.</Text>
            ) : !checkout ? (
              <Text style={[styles.center, ink]}>Update the Android app to use checkout.</Text>
            ) : (
              <View style={{ gap: 12 }}>
                {!!notice && <Text style={[styles.center, ink]}>{notice}</Text>}
                <Button
                  size='lg'
                  style={{ borderRadius: 32 }}
                  title={offer.mode === 'test' ? 'Try test checkout' : `Get Pro for ₹${price}`}
                  isLoading={busy}
                  disabled={isFetching}
                  onPress={pay}
                />
                <View style={[styles.row, { justifyContent: 'center', gap: 6 }]}>
                  <Feather name='lock' size={13} color={c.mutedForeground} />
                  <Text style={muted}>Secure checkout by Razorpay</Text>
                </View>
              </View>
            )}
          </View>
        </Animated.View>
        {!active && <Text style={[styles.center, muted]}>{email}</Text>}
        <Text style={[styles.heading, ink]}>{active ? 'Your benefits' : 'Why go Pro?'}</Text>
        <View style={[styles.card, { backgroundColor: c.card }]}>
          {benefits.map(([icon, title, detail], i) => (
            <View
              key={icon}
              style={[
                styles.row,
                styles.feature,
                { borderTopColor: c.hairline, borderTopWidth: i ? StyleSheet.hairlineWidth : 0 },
              ]}
            >
              <Feather name={icon} size={22} color={accent} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[styles.title, ink]}>{title}</Text>
                <Text style={[styles.detail, muted]}>{detail}</Text>
              </View>
            </View>
          ))}
        </View>
        <PaymentHistory
          items={history.data}
          isLoading={history.isLoading}
          isError={history.isError}
          isFetching={history.isFetching}
          onRetry={() => void refetchHistory()}
        />
      </ScrollView>
    </View>
  );
}
const styles = StyleSheet.create({
  page: { padding: 18, gap: 16, paddingBottom: DECK_CLEARANCE },
  plan: { padding: 18, borderRadius: 22, borderWidth: 1, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  price: { fontSize: 25, fontWeight: '800', letterSpacing: -1 },
  year: { fontSize: 14, fontWeight: '500', letterSpacing: 0 },
  heading: { fontSize: 21, fontWeight: '800', letterSpacing: -0.5 },
  card: { borderRadius: 20, paddingHorizontal: 16 },
  feature: { paddingVertical: 14 },
  title: { fontSize: 16, fontWeight: '600' },
  detail: { fontSize: 14, lineHeight: 20 },
  center: { textAlign: 'center', lineHeight: 21 },
});
