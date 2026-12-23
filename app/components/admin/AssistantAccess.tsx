import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { useAssistantAccess, useChangeAccess, useAssistantMode } from '@/lib/assistant/access';
import Toggle from '@/components/ui/Toggle';

export function AssistantAccess() {
  const access = useAssistantAccess();
  const change = useChangeAccess();
  const mode = useAssistantMode(access.data?.ownerMode);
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
            <Toggle
              accessibilityLabel='Allow all users to use the assistant'
              disabled={change.isPending || access.isFetching}
              value={everyone}
              onValueChange={(value) => change.mutate(value)}
            />
          }
        />
      )}
      {access.allowed && access.data?.agentAvailable && (
        <SettingsRow
          icon='zap'
          label='AI assistant actions'
          detailLines={0}
          detail={
            access.data.ownerMode
              ? 'On this phone, Groq can receive full requests, names and message drafts. Owner mode can send clearly dictated messages to verified recent chats without confirmation.'
              : 'On this phone, send your full requests to Groq, including names and message drafts.'
          }
          trailing={
            <Toggle
              accessibilityLabel='Send full assistant requests to Groq'
              disabled={mode.loading}
              value={mode.enabled}
              onValueChange={mode.setEnabled}
            />
          }
        />
      )}
    </SettingsGroup>
  );
}
