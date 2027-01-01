import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { CURRENT_APP_VERSION } from '@/stores/appUpdateStore';
import { toast } from '@/context/ToastContext';
import { AppState, Linking, View } from 'react-native';
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '@/utils/hooks/useApi';
import { recordCreator } from '@/lib/creator';
import { SettingsGroup, SettingsRow } from './SettingsGroup';

const labels = { title: 'Profile title', theme: 'Profile theme', motion: 'Photo animation' };
type Field = keyof typeof labels;
type Extras = {
  minutes: number;
  plays: number;
  tracks: number;
  pro: boolean;
  options: Record<Field, string[]>;
} & Partial<Record<Field, string>>;
export function useExtras(userid: number) {
  return useQuery({
    queryKey: ['extras', userid],
    queryFn: async () => (await api.get<Extras>('/api/profile/extras')).data,
  });
}
export default function CreatorSettings({ userid }: { userid: number }) {
  const { data, refetch } = useExtras(userid);
  useFocusEffect(
    useCallback(() => {
      // Checkout runs in the browser while the profile tab remains mounted.
      void refetch({ cancelRefetch: false });
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') void refetch();
      });
      return () => subscription.remove();
    }, [refetch])
  );
  const [editing, setEditing] = useState<Field | null>(null);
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
  const save = useMutation({
    mutationFn: (change: { field: Field; value: string }) => api.put('/api/profile/style', change),
    onSuccess: async () => {
      await refetch();
      setEditing(null);
    },
    onError: () => toast('Could not save profile style', { type: 'error' }),
  });
  if (!data) return null;
  return (
    <SettingsGroup card>
      <SettingsRow
        icon='bar-chart-2'
        label='Last 30 days'
        detailLines={2}
        detail={`${data.minutes} minutes · ${data.plays} plays · ${data.tracks} distinct songs`}
      />
      {!data.pro && (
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
      {data.pro &&
        (Object.keys(labels) as Field[]).map((field) => (
          <View key={field}>
            <SettingsRow
              icon={field === 'title' ? 'tag' : field === 'motion' ? 'activity' : 'droplet'}
              label={labels[field]}
              value={data[field] || 'None'}
              onPress={() => setEditing(editing === field ? null : field)}
            />
            {editing === field &&
              ['', ...data.options[field]].map((value) => (
                <SettingsRow
                  key={value}
                  label={value || 'None'}
                  icon={data[field] === value ? 'check' : 'circle'}
                  onPress={save.isPending ? undefined : () => save.mutate({ field, value })}
                />
              ))}
          </View>
        ))}
      {data.pro && (
        <SettingsRow
          icon='help-circle'
          label='Priority support'
          onPress={() => setSupport(!support)}
        />
      )}
      {data.pro && support && (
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
    </SettingsGroup>
  );
}

type Report = {
  impressions: string;
  dismissals: string;
  portfolioClicks: string;
  supportClicks: string;
  conversions: string;
};
export function CreatorReport({ userid }: { userid: number }) {
  const { data } = useQuery({
    queryKey: ['creatorReport', userid],
    queryFn: async () => (await api.get<Report>('/api/creator/report')).data,
  });
  if (!data) return null;
  return (
    <SettingsGroup title='Creator analytics · unique accounts' card>
      <SettingsRow icon='eye' label='Introductions' value={data.impressions} />
      <SettingsRow icon='x' label='Manually closed' value={data.dismissals} />
      <SettingsRow icon='external-link' label='Portfolio clicks' value={data.portfolioClicks} />
      <SettingsRow icon='heart' label='Support clicks' value={data.supportClicks} />
      <SettingsRow
        icon='check-circle'
        label='Paying accounts'
        detail='Paid order placed within 7 days of first support click'
        detailLines={2}
        value={data.conversions}
      />
    </SettingsGroup>
  );
}
