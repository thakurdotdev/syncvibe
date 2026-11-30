import { Input } from '@/components/ui/input';
import { useTheme } from '@/context/ThemeContext';
import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { AdminActionSheet } from './AdminActionSheet';

/** Deletes an account for good. Asks for the username, as the server does. */
export function DeleteUserSheet({
  isVisible,
  onClose,
  username,
  onConfirm,
}: {
  isVisible: boolean;
  onClose: () => void;
  username: string;
  onConfirm: (body: { reason: string; confirm: string }) => Promise<void>;
}) {
  const { colors } = useTheme();
  const [typed, setTyped] = useState('');
  const matches = typed.trim().replace(/^@/, '').toLowerCase() === username.toLowerCase();

  return (
    <AdminActionSheet
      isVisible={isVisible}
      onClose={onClose}
      icon='trash-2'
      destructive
      title={`Delete @${username}?`}
      description='Their profile, playlists, likes, history and conversations are deleted. This can’t be undone. Suspend instead if it might be lifted.'
      confirmLabel='Delete account'
      canConfirm={matches}
      onConfirm={(reason) => onConfirm({ reason, confirm: typed.trim() })}
    >
      <Input
        variant='filled'
        placeholder={`Type ${username} to confirm`}
        value={typed}
        onChangeText={setTyped}
        autoCapitalize='none'
        autoCorrect={false}
        leftIcon={<Feather name='at-sign' size={18} color={colors.mutedForeground} />}
      />
    </AdminActionSheet>
  );
}
