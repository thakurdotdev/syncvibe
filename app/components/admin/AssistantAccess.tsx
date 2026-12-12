import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { useAssistantAccess, useChangeAccess } from '@/lib/assistant/access';
import { useTheme } from '@/context/ThemeContext';
import { Switch } from 'react-native';

export function AssistantAccess() {
  const access = useAssistantAccess();
  const change = useChangeAccess();
  const { colors } = useTheme();
  const everyone = access.data?.everyone ?? false;
  return (
    <SettingsGroup card title='Voice assistant'>
      {access.isError ? (
        <SettingsRow
          icon='refresh-cw'
          label='Retry loading access'
          onPress={() => void access.refetch()}
        />
      ) : (
        <SettingsRow
          icon='mic'
          label='Allow all users'
          detail={
            change.isError
              ? 'Couldn’t save. Try again.'
              : access.isPending
                ? 'Checking access…'
                : everyone
                  ? 'All signed-in users'
                  : 'Admins only'
          }
          trailing={
            <Switch
              accessibilityLabel='Allow all users to use the assistant'
              disabled={change.isPending || access.isFetching}
              value={everyone}
              onValueChange={(value) => change.mutate(value)}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          }
        />
      )}
    </SettingsGroup>
  );
}
