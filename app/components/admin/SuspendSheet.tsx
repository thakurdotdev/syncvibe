import { Segmented, type SegmentOption } from '@/components/ui/Segmented';
import { useTheme } from '@/context/ThemeContext';
import { formatDateTime } from '@/lib/admin';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AdminActionSheet } from './AdminActionSheet';

type Length = '1d' | '7d' | '30d' | 'lifted';

const LENGTHS: SegmentOption<Length>[] = [
  { value: '1d', label: '1 day' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'lifted', label: 'Until lifted' },
];

const DAYS: Record<Length, number | null> = { '1d': 1, '7d': 7, '30d': 30, lifted: null };

const endOf = (length: Length) => {
  const days = DAYS[length];
  return days === null ? null : new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
};

/** Suspends an account for a while, or until someone lifts it. Signs it out everywhere. */
export function SuspendSheet({
  isVisible,
  onClose,
  name,
  onConfirm,
}: {
  isVisible: boolean;
  onClose: () => void;
  name: string;
  onConfirm: (body: { reason: string; until: string | null }) => Promise<void>;
}) {
  const { colors } = useTheme();
  const [length, setLength] = useState<Length>('7d');
  const until = endOf(length);

  return (
    <AdminActionSheet
      isVisible={isVisible}
      onClose={onClose}
      icon='slash'
      destructive
      title={`Suspend ${name}?`}
      description='They’re signed out on every device and can’t sign in until it ends. You can lift it at any time.'
      confirmLabel='Suspend'
      onConfirm={(reason) => onConfirm({ reason, until: endOf(length) })}
    >
      <View style={styles.lengths}>
        <Segmented
          options={LENGTHS}
          value={length}
          onChange={setLength}
          accessibilityLabel='How long'
        />
        <Text style={[styles.until, { color: colors.mutedForeground }]}>
          {until ? `Ends ${formatDateTime(until)}` : 'Lasts until you lift it'}
        </Text>
      </View>
    </AdminActionSheet>
  );
}

const styles = StyleSheet.create({
  lengths: { gap: 8 },
  until: { fontSize: 13, textAlign: 'center' },
});
