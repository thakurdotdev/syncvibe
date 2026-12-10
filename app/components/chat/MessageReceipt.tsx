import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useTheme } from '@/context/ThemeContext';
import type { MessageStatus } from '@/stores/chatStore';

const RECEIPT = {
  sending: { name: 'clock-outline', label: 'Sending' },
  failed: { name: 'alert-circle', label: 'Not sent' },
  sent: { name: 'check', label: 'Sent' },
  delivered: { name: 'check-all', label: 'Delivered' },
  read: { name: 'check-all', label: 'Read' },
} as const;

export function MessageReceipt({ status }: { status: MessageStatus }) {
  const { colors } = useTheme();
  const { name, label } = RECEIPT[status];

  return (
    <MaterialCommunityIcons
      name={name}
      size={16}
      color={status === 'read' ? colors.receipt : colors.mutedForeground}
      accessibilityLabel={label}
    />
  );
}
