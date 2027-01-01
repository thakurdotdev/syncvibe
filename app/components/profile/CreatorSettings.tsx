import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { CURRENT_APP_VERSION } from '@/stores/appUpdateStore';
import { toast } from '@/context/ToastContext';
import { AppState, Linking, View } from 'react-native';
import { useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '@/utils/hooks/useApi';
import { recordCreator } from '@/lib/creator';
import { SettingsGroup, SettingsRow } from './SettingsGroup';

export type Cover = { id: string; name: string; image: string; accent: string; premium: boolean };
export type Design = { theme: string; title: string; frame: string; motion: string };
export type ProfileStyle = Design & { pro: boolean; cover: Cover };
export type Extras = ProfileStyle & {
  minutes: number;
  plays: number;
  tracks: number;
  themes: Cover[];
  options: Record<keyof Design, string[]>;
};
export function useExtras(userid: number) {
  return useQuery({
    queryKey: ['extras', userid],
    queryFn: async () => (await api.get<Extras>('/api/profile/extras')).data,
  });
}
export function useFocusedExtras(userid: number) {
  const query = useExtras(userid);
  const { refetch } = query;
  useFocusEffect(
    useCallback(() => {
      // Checkout runs in the browser while the profile or editor remains mounted.
      void refetch({ cancelRefetch: false });
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') void refetch();
      });
      return () => subscription.remove();
    }, [refetch])
  );
  return query;
}

export default function CreatorSettings({ userid, admin }: { userid: number; admin: boolean }) {
  const { data } = useFocusedExtras(userid);
  const [message, setMessage] = useState('');
  const [support, setSupport] = useState(false);
  const send = useMutation({
    mutationFn: () =>
      api.post('/api/app/feedback', {
        kind: 'bug',
        priority: true,
        appVersion: CURRENT_APP_VERSION,
        message,
      }),
    onSuccess: () => {
      setMessage('');
      setSupport(false);
      toast('Sent to priority support', { type: 'success' });
    },
    onError: () => toast('Could not send. Try again later.', { type: 'error' }),
  });

  return (
    <SettingsGroup card>
      <SettingsRow
        icon='settings'
        label='Settings'
        onPress={() => router.push('/profile-settings')}
      />
      {data && !data.pro && (
        <SettingsRow
          icon='heart'
          label='Support SyncVibe'
          detail='Explore Pro on the web'
          onPress={() => {
            void recordCreator('support');
            void Linking.openURL('https://syncvibe.thakur.dev/plans').catch(() => {});
          }}
        />
      )}
      {data?.pro && (
        <SettingsRow
          icon='help-circle'
          label='Priority support'
          onPress={() => setSupport(!support)}
        />
      )}
      {data?.pro && support && (
        <View style={{ padding: 14, gap: 10 }}>
          <Input
            multiline
            maxLength={2000}
            labelText='Sending shares your account email with support so we can reply.'
            placeholder='How can we help?'
            value={message}
            onChangeText={setMessage}
          />
          <Button
            title='Send request'
            disabled={!message.trim() || send.isPending}
            onPress={() => send.mutate()}
          />
        </View>
      )}
      {admin && <SettingsRow icon='shield' label='Admin' onPress={() => router.push('/admin')} />}
    </SettingsGroup>
  );
}
