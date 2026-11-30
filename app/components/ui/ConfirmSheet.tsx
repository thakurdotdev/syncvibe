import SwipeableModal from '@/components/SwipeableModal';
import { SheetLayout } from '@/components/security/SheetLayout';
import { Button } from '@/components/ui/button';
import { SHEET_CLOSE_WAIT_MS } from '@/lib/motion';
import type Feather from '@expo/vector-icons/Feather';
import { useEffect, useRef } from 'react';

/**
 * A yes-or-no question as a bottom sheet, in place of the system alert (which looks different on
 * every Android skin and can't follow the theme). The confirmed action runs once the sheet has
 * closed, so a screen that changes because of it (signed out, left a room) doesn't change under
 * a sheet that is still moving.
 */
export function ConfirmSheet({
  isVisible,
  onClose,
  onConfirm,
  icon,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
}: {
  isVisible: boolean;
  onClose: () => void;
  onConfirm: () => void;
  icon: keyof typeof Feather.glyphMap;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const confirm = () => {
    onClose();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(onConfirm, SHEET_CLOSE_WAIT_MS);
  };

  return (
    <SwipeableModal isVisible={isVisible} onClose={onClose} maxHeight='60%'>
      <SheetLayout
        icon={icon}
        tone={destructive ? 'destructive' : 'primary'}
        title={title}
        description={description}
      >
        <Button size='lg' variant={destructive ? 'destructive' : 'default'} onPress={confirm}>
          {confirmLabel}
        </Button>
        <Button size='lg' variant='ghost' onPress={onClose}>
          {cancelLabel}
        </Button>
      </SheetLayout>
    </SwipeableModal>
  );
}
