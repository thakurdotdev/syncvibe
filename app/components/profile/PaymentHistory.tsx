import Feather from '@expo/vector-icons/Feather';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import { proArtwork } from '@/theme/color';

export type PaymentRecord = {
  paymentid: number;
  mode?: 'test' | 'live';
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  amount: number;
  currency: string;
  status: string;
  createdAt: string;
};

type Props = {
  items: PaymentRecord[] | undefined;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  onRetry: () => void;
};

const formatAmount = (amount: number, currency: string) => {
  const value = amount / 100;
  const formatted = value.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return currency === 'INR' ? `₹${formatted}` : `${currency} ${formatted}`;
};

const formatDate = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

async function copyId(label: string, value: string) {
  try {
    await Clipboard.setStringAsync(value);
    toast(`${label} copied`, { type: 'success' });
  } catch {
    toast(`Couldn’t copy ${label.toLowerCase()}`, { type: 'error' });
  }
}

export function PaymentHistory({ items, isLoading, isError, isFetching, onRetry }: Props) {
  const { colors: c, theme } = useTheme();
  const accent = proArtwork[theme];
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const ink = { color: c.foreground };
  const muted = { color: c.mutedForeground };

  return (
    <View style={styles.section}>
      <Text style={[styles.heading, ink]}>Payment history</Text>
      <View style={[styles.card, { backgroundColor: c.card }]}>
        {isLoading ? (
          <View style={styles.state}>
            <ActivityIndicator color={c.primary} />
          </View>
        ) : isError ? (
          <View style={[styles.state, { gap: 10 }]}>
            <Text style={[styles.detail, muted]}>Couldn’t load payment history.</Text>
            <Button
              size='sm'
              variant='outline'
              title='Retry'
              isLoading={isFetching}
              onPress={onRetry}
            />
          </View>
        ) : !items?.length ? (
          <View style={styles.empty}>
            <Feather name='file-text' size={18} color={c.mutedForeground} />
            <Text style={[styles.detail, muted]}>No payments yet.</Text>
          </View>
        ) : (
          items.map((item, i) => {
            const paid = item.status === 'PAID';
            const failed = item.status === 'FAILED';
            const expanded = expandedId === item.paymentid;
            const statusLabel = paid ? 'Paid' : failed ? 'Failed' : item.status;
            const iconName = paid ? 'check' : failed ? 'x' : 'clock';
            const iconColor = failed ? c.destructive : paid ? accent : c.mutedForeground;
            return (
              <View
                key={item.paymentid}
                style={{
                  borderTopColor: c.hairline,
                  borderTopWidth: i ? StyleSheet.hairlineWidth : 0,
                }}
              >
                <Pressable
                  accessibilityRole='button'
                  accessibilityState={{ expanded }}
                  onPress={() => setExpandedId(expanded ? null : item.paymentid)}
                  style={({ pressed }) => [styles.item, pressed && { backgroundColor: c.hairline }]}
                >
                  <View style={[styles.badge, { backgroundColor: c.raised }]}>
                    <Feather name={iconName} size={16} color={iconColor} />
                  </View>
                  <View style={styles.body}>
                    <View style={styles.titleRow}>
                      <Text style={[styles.title, ink]}>SyncVibe Pro</Text>
                      {item.mode === 'test' && (
                        <View style={[styles.pill, { backgroundColor: c.raised }]}>
                          <Text style={[styles.pillText, muted]}>Test</Text>
                        </View>
                      )}
                    </View>
                    <Text style={[styles.meta, muted]}>
                      {formatDate(item.createdAt)} · {statusLabel}
                    </Text>
                  </View>
                  <View style={styles.trailing}>
                    <Text style={[styles.amount, failed ? muted : ink]}>
                      {formatAmount(item.amount, item.currency)}
                    </Text>
                    <Feather
                      name={expanded ? 'chevron-up' : 'chevron-down'}
                      size={15}
                      color={c.mutedForeground}
                    />
                  </View>
                </Pressable>
                {expanded && (
                  <View style={[styles.details, { borderTopColor: c.hairline }]}>
                    {item.razorpayPaymentId && (
                      <DetailRow
                        label='Payment ID'
                        value={item.razorpayPaymentId}
                        onCopy={() => void copyId('Payment ID', item.razorpayPaymentId!)}
                      />
                    )}
                    <DetailRow
                      label='Order ID'
                      value={item.razorpayOrderId}
                      onCopy={() => void copyId('Order ID', item.razorpayOrderId)}
                    />
                  </View>
                )}
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}

function DetailRow({ label, value, onCopy }: { label: string; value: string; onCopy: () => void }) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole='button'
      accessibilityLabel={`Copy ${label}`}
      onPress={onCopy}
      style={styles.detailRow}
    >
      <View style={styles.detailText}>
        <Text style={[styles.meta, { color: c.mutedForeground }]}>{label}</Text>
        <Text selectable numberOfLines={1} style={[styles.idValue, { color: c.foreground }]}>
          {value}
        </Text>
      </View>
      <Feather name='copy' size={15} color={c.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  heading: { fontSize: 21, fontWeight: '800', letterSpacing: -0.5 },
  card: { borderRadius: 20, overflow: 'hidden' },
  state: { paddingVertical: 20, paddingHorizontal: 16, alignItems: 'center' },
  empty: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 16 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  badge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  title: { fontSize: 15, fontWeight: '600' },
  pill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  pillText: { fontSize: 11, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 18 },
  trailing: { alignItems: 'flex-end', flexDirection: 'row', gap: 6 },
  amount: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  detail: { fontSize: 14, lineHeight: 20 },
  details: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  detailText: { flex: 1, gap: 1 },
  idValue: { fontSize: 13, fontWeight: '500', fontVariant: ['tabular-nums'] },
});
