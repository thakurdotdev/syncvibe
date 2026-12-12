import { StackHeader } from '@/components/ui/AppHeader';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { MessagePreview, MusicPreview } from '@/components/assistant/Preview';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/Segmented';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { toast } from '@/context/ToastContext';
import { useAssistantAccess } from '@/lib/assistant/access';
import {
  checkAccess,
  control,
  deliver,
  play,
  prepare,
  save,
  type Music,
  type Draft,
} from '@/lib/assistant/actions';
import { clearSleepTimer, setSleepTimerMinutes } from '@/stores/sleepTimerStore';
import { listen } from '@/lib/assistant/speech';
import { Feather } from '@expo/vector-icons';
import axios from 'axios';
import { useFocusEffect } from 'expo-router';
import { useState, useRef, useCallback } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const examples = [
  'Play Arijit Singh romantic music',
  'Create a playlist called Midnight Love with 20 Hindi songs',
  'Play something based on my taste',
  'Send hi to Pankaj',
  'Send this song to Pankaj',
  'Set a sleep timer for 30 minutes',
];
const locales = [
  { value: 'en-IN', label: 'English (India)' },
  { value: 'hi-IN', label: 'हिन्दी' },
];

export default function AssistantScreen() {
  const { colors } = useTheme();
  const { user } = useUser();
  const access = useAssistantAccess();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [locale, setLocale] = useState('en-IN');
  const [ai, setAI] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<Music | Draft | null>(null);
  const running = useRef(false);
  const generation = useRef(0);
  useFocusEffect(
    useCallback(
      () => () => {
        generation.current++;
      },
      []
    )
  );

  function edit(value: string) {
    setPlan(null);
    setError('');
    setText(value);
  }

  async function run(task: (active: () => boolean) => Promise<void>) {
    if (running.current || !user?.userid) return;
    Keyboard.dismiss();
    running.current = true;
    setBusy(true);
    setError('');
    const current = generation.current;
    const active = () => current === generation.current;
    try {
      await checkAccess();
      if (active()) await task(active);
    } catch (err) {
      if (active())
        setError(
          axios.isAxiosError(err)
            ? (err.response?.data?.message ?? 'Couldn’t connect. Try again.')
            : err instanceof Error
              ? err.message
              : 'Try again.'
        );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function submit() {
    void run(async (active) => {
      setPlan(null);
      const result = await prepare(text.trim(), ai && !!access.data?.aiAvailable, user!.userid);
      if (!active()) return;
      if (result.kind === 'timer') {
        if (result.minutes) setSleepTimerMinutes(result.minutes);
        else clearSleepTimer();
        toast(
          result.minutes
            ? 'Sleep timer set for ' + result.minutes + ' minutes'
            : 'Sleep timer canceled'
        );
        return;
      }
      if (result.kind === 'control') {
        control(result.action);
        toast('Playback updated');
        return;
      }
      setPlan(result);
      if (result.kind === 'music' && !result.filters.playlist) play(result.songs);
    });
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title='Voice assistant' />
      <KeyboardAwareScrollView
        keyboardShouldPersistTaps='handled'
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}
      >
        {access.isPending ? (
          <ActivityIndicator color={colors.primary} />
        ) : access.isError ? (
          <Button title='Retry access check' onPress={() => void access.refetch()} />
        ) : !access.data.allowed ? (
          <Text style={{ color: colors.foreground }}>Available to admins only.</Text>
        ) : (
          <>
            {Platform.OS === 'android' && (
              <>
                <Segmented
                  options={locales}
                  value={locale}
                  onChange={setLocale}
                  accessibilityLabel='Recognition language'
                />
                <Button
                  title='Speak'
                  icon={<Feather name='mic' size={20} color={colors.primaryForeground} />}
                  disabled={busy}
                  onPress={() =>
                    void run(async (active) => {
                      try {
                        const transcript = await listen(locale);
                        if (transcript && active()) edit(transcript);
                      } catch {
                        setError('Speech recognition is unavailable. Type your request below.');
                      }
                    })
                  }
                />
                <Text style={{ color: colors.mutedForeground }}>
                  Your phone’s speech service may process audio online. Review the text before
                  continuing.
                </Text>
              </>
            )}
            <Input
              labelText='Your request'
              placeholder='Play a song or send a message'
              maxLength={300}
              value={text}
              onChangeText={edit}
              editable={!busy}
              returnKeyType='go'
              onSubmitEditing={() => {
                if (text.trim()) submit();
              }}
            />
            {access.data.aiAvailable && (
              <SettingsRow
                icon='cpu'
                label='AI music search'
                detail='Send music requests to Groq if needed'
                trailing={
                  <Switch
                    accessibilityLabel='Enable Groq music search'
                    value={ai}
                    onValueChange={setAI}
                    disabled={busy}
                    trackColor={{ true: colors.primary, false: colors.border }}
                  />
                }
              />
            )}
            <Button
              title='Continue'
              disabled={busy || !text.trim()}
              isLoading={busy}
              onPress={submit}
            />
            {error && (
              <Text accessibilityLiveRegion='polite' style={{ color: colors.destructive }}>
                {error}
              </Text>
            )}
            {plan?.kind === 'draft' && (
              <MessagePreview
                draft={plan}
                busy={busy}
                onSend={(person, draft) =>
                  void run(async () => {
                    await deliver(person, draft);
                    edit('');
                  })
                }
              />
            )}
            {plan?.kind === 'music' && (
              <MusicPreview
                music={plan}
                busy={busy}
                onPlay={() => void run(async () => play(plan.songs))}
                onSave={(name, alsoPlay) =>
                  void run(async (active) => {
                    await save(name, plan.songs);
                    edit('');
                    toast('Playlist created', { type: 'success' });
                    if (active() && alsoPlay) play(plan.songs);
                  })
                }
              />
            )}
            {!plan && !busy && (
              <SettingsGroup title='Try a request' card>
                {examples.map((example) => (
                  <SettingsRow
                    key={example}
                    icon='arrow-up-left'
                    label={example}
                    onPress={() => edit(example)}
                  />
                ))}
              </SettingsGroup>
            )}
          </>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}
const styles = StyleSheet.create({ root: { flex: 1 }, body: { padding: 20, gap: 16 } });
