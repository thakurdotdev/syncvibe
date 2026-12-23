import { StackHeader } from '@/components/ui/AppHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/Segmented';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import { CURRENT_APP_VERSION } from '@/stores/appUpdateStore';
import useApi from '@/utils/hooks/useApi';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { router, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { Dimensions, StyleSheet, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Device from 'expo-device';
import { getNetworkStateAsync } from 'expo-network';
import { usePlayerStore } from '@/stores/playerStore';
import { bugContext } from '@/lib/bugContext';
import PressableScale from '@/components/ui/PressableScale';
import { adminKeys, type BugDetails } from '@/lib/admin';

const device = [
  [Device.manufacturer, Device.modelName].filter(Boolean).join(' '),
  [Device.osName, Device.osVersion].filter(Boolean).join(' '),
  Device.platformApiLevel ? 'API ' + Device.platformApiLevel : null,
]
  .filter(Boolean)
  .join(' · ')
  .slice(0, 200);

export default function FeedbackScreen() {
  const { colors, theme, palette } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const navigation = useNavigation();
  const api = useApi();
  const client = useQueryClient();
  const [kind, setKind] = useState<'idea' | 'bug'>('idea');
  const bug = kind === 'bug';
  const [suggestion, setSuggestion] = useState('');
  const [problem, setProblem] = useState('');
  const message = bug ? problem : suggestion;
  const setMessage = bug ? setProblem : setSuggestion;
  const [include, setInclude] = useState(true);
  const [preview, setPreview] = useState(false);
  const [network, setNetwork] = useState<string>();
  const [context] = useState<BugDetails>(() => {
    const { width, height, fontScale } = Dimensions.get('window');
    const player = usePlayerStore.getState();
    const playback = !player.currentSong
      ? 'Idle'
      : [
          player.isLoading ? 'Loading' : player.isPlaying ? 'Playing' : 'Paused',
          player.playlist.length + ' queued',
          player.shuffleMode ? 'Shuffle on' : 'Shuffle off',
          'Repeat ' + player.repeatMode,
        ].join(' · ');
    return {
      device,
      recent: bugContext.snapshot(),
      playback,
      display:
        Math.round(width) +
        ' × ' +
        Math.round(height) +
        ' dp · ' +
        Math.round(fontScale * 100) +
        '% text · ' +
        theme +
        ' · ' +
        palette,
    };
  });
  useEffect(() => {
    if (!bug || !include) return;
    let active = true;
    getNetworkStateAsync()
      .then((state) => {
        if (active) setNetwork(state.isConnected === false ? 'Offline' : state.type);
      })
      .catch(() => {
        /* Network details are optional. */
      });
    return () => {
      active = false;
    };
  }, [bug, include]);
  const details = bug && include ? { ...context, network } : undefined;
  const send = useMutation({
    mutationFn: () =>
      api.post('/api/app/feedback', {
        kind,
        message: message.trim(),
        appVersion: CURRENT_APP_VERSION,
        details,
      }),
    retry: false,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: adminKeys.feedback });
      setMessage('');
      toast('Thanks for your feedback!', { type: 'success' });
      if (navigation.isFocused()) router.back();
    },
  });
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StackHeader title='Send feedback' />
      <KeyboardAwareScrollView
        keyboardShouldPersistTaps='handled'
        contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}
      >
        <Segmented
          options={[
            { value: 'idea', label: 'Suggestion' },
            { value: 'bug', label: 'Report a bug' },
          ]}
          value={kind}
          onChange={(value) => {
            if (!send.isPending) setKind(value);
          }}
          accessibilityLabel='Feedback type'
        />
        <Input
          key={kind}
          multiline
          labelText={bug ? 'What went wrong?' : 'What would you improve?'}
          placeholder={
            bug
              ? 'For example, the queue stopped responding to swipes.'
              : 'Tell us how this would help you.'
          }
          value={message}
          editable={!send.isPending}
          onChangeText={setMessage}
          maxLength={2000}
          inputStyle={styles.message}
          textAlignVertical='top'
        />
        <Text style={[styles.counter, { color: colors.mutedForeground }]}>
          {message.length} / 2,000
        </Text>
        {bug && (
          <View style={styles.group}>
            <PressableScale
              accessibilityRole='button'
              accessibilityState={{ expanded: preview }}
              onPress={() => setPreview(!preview)}
              style={styles.summary}
            >
              <Text style={[styles.note, { color: colors.mutedForeground, flex: 1 }]}>
                {include
                  ? 'Device details and recent app activity attached'
                  : 'Technical details removed'}
              </Text>
              <Text style={{ color: colors.primary }}>{preview ? 'Hide' : 'Review'}</Text>
            </PressableScale>
            {preview && (
              <View style={[styles.panel, { backgroundColor: colors.card }]}>
                <Text style={[styles.note, { color: colors.foreground }]}>
                  {[
                    context.device,
                    context.display,
                    network && 'Network · ' + network,
                    'Player · ' + context.playback,
                    context.recent && 'Recent · ' + context.recent,
                  ]
                    .filter(Boolean)
                    .join('\n')}
                </Text>
                <Button
                  variant='secondary'
                  size='sm'
                  disabled={send.isPending}
                  title={include ? 'Remove details' : 'Attach details'}
                  onPress={() => setInclude(!include)}
                />
              </View>
            )}
          </View>
        )}
        <Text style={[styles.note, { color: colors.mutedForeground }]}>
          Sent with SyncVibe {CURRENT_APP_VERSION}. Leave out private information.
        </Text>
        {send.isError && (
          <Text accessibilityRole='alert' style={{ color: colors.destructive }}>
            {isAxiosError(send.error) && send.error.response?.status === 429
              ? 'Too many submissions. Try again in 10 minutes.'
              : 'Couldn’t send your message. Please try again.'}
          </Text>
        )}
        <Button
          title={bug ? 'Send report' : 'Send suggestion'}
          disabled={!message.trim() || send.isPending}
          isLoading={send.isPending}
          onPress={() => send.mutate()}
        />
      </KeyboardAwareScrollView>
    </View>
  );
}
const styles = StyleSheet.create({
  group: { gap: 8 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  panel: { padding: 14, borderRadius: 14, gap: 12 },
  content: { padding: 20, gap: 20 },
  message: { minHeight: 156, maxHeight: 260, paddingVertical: 14 },
  note: { fontSize: 14, lineHeight: 21 },
  counter: { textAlign: 'right', marginTop: -12, fontSize: 12 },
});
