import SwipeableModal from '@/components/SwipeableModal';
import { SheetLayout } from '@/components/security/SheetLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTheme } from '@/context/ThemeContext';
import type { FeatherIcon } from '@/lib/admin';
import Feather from '@expo/vector-icons/Feather';
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';

const MIN_REASON = 3;

/**
 * Every action in the portal asks why: the reason goes into the audit log. Extra controls (how
 * long, which fields) go in `children`. `onConfirm` throwing keeps the sheet open to retry; the
 * caller shows the error. Give it a new `key` for each opening.
 */
export function AdminActionSheet({
  isVisible,
  onClose,
  icon,
  title,
  description,
  confirmLabel,
  destructive = false,
  canConfirm = true,
  reasonPlaceholder = 'Why? Only admins see this',
  onConfirm,
  children,
}: {
  isVisible: boolean;
  onClose: () => void;
  icon: FeatherIcon;
  title: string;
  description?: string;
  confirmLabel: string;
  destructive?: boolean;
  /** False while the extra controls aren't filled in. */
  canConfirm?: boolean;
  reasonPlaceholder?: string;
  onConfirm: (reason: string) => Promise<void>;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const trimmed = reason.trim();
  const ready = canConfirm && trimmed.length >= MIN_REASON;

  const confirm = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      await onConfirm(trimmed);
      onClose();
    } catch {
      // Shown by the caller; the sheet stays open so it can be retried.
    } finally {
      setBusy(false);
    }
  };

  return (
    <SwipeableModal isVisible={isVisible} onClose={onClose} maxHeight='90%'>
      <SheetLayout
        icon={icon}
        tone={destructive ? 'destructive' : 'primary'}
        title={title}
        description={description}
      >
        {children}
        <Input
          variant='filled'
          placeholder={reasonPlaceholder}
          value={reason}
          onChangeText={setReason}
          maxLength={500}
          returnKeyType='done'
          onSubmitEditing={confirm}
          leftIcon={<Feather name='file-text' size={18} color={colors.mutedForeground} />}
        />
        <Text style={[styles.note, { color: colors.mutedForeground }]}>
          Saved in the audit log with your name.
        </Text>
        <Button
          size='lg'
          variant={destructive ? 'destructive' : 'default'}
          isLoading={busy}
          disabled={!ready}
          onPress={confirm}
        >
          {confirmLabel}
        </Button>
        <Button size='lg' variant='ghost' disabled={busy} onPress={onClose}>
          Cancel
        </Button>
      </SheetLayout>
    </SwipeableModal>
  );
}

const styles = StyleSheet.create({
  note: { fontSize: 12.5, marginTop: -4 },
});
