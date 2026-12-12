import { useState } from 'react';
import SwipeableModal from '@/components/SwipeableModal';
import { SheetLayout } from '@/components/security/SheetLayout';
import { HeaderIconButton, HeaderOrb, StackHeader } from '@/components/ui/AppHeader';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { MessagePreview, MusicPreview } from '@/components/assistant/Preview';
import { VoiceAura, useVoiceLevel } from '@/components/assistant/VoiceAura';
import { usePlayerStore } from '@/stores/playerStore';
import { VoicePanel, useVoiceMode } from '@/components/assistant/VoicePanel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { useAssistantAccess } from '@/lib/assistant/access';
import { control, deliver, play, save } from '@/lib/assistant/actions';
import { useAssistant } from '@/lib/assistant/useAssistant';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const examples = [
  'Play Arijit Singh romantic music',
  'Make a playlist called Midnight Love and play it',
  'Send hi to Pankaj',
  'Send this song to Pankaj',
  'Set a sleep timer for 30 minutes',
];
function PrivacyInfo({ aiAvailable }: { aiAvailable: boolean }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <HeaderIconButton
        icon='information-circle-outline'
        label='How the assistant handles requests'
        tone='plain'
        onPress={() => setOpen(true)}
      />
      <SwipeableModal isVisible={open} onClose={close} maxHeight='80%'>
        <SheetLayout
          icon='shield'
          title='Voice and privacy'
          description={[
            'Compatible phones switch between English and Hindi as you speak. Otherwise, Hindi is used on Hindi devices and English on other devices.',
            'Your phone may process speech online. The assistant reads recipient names aloud for confirmation. Message text stays on screen.',
            aiAvailable
              ? 'SyncVibe searches its catalog. Groq may rank matches using music keywords and public song titles, artists and albums. SyncVibe does not send your full voice request to Groq.'
              : null,
          ]
            .filter(Boolean)
            .join('\n\n')}
        >
          <Button title='Done' onPress={close} />
        </SheetLayout>
      </SwipeableModal>
    </>
  );
}

export default function AssistantScreen() {
  const { colors } = useTheme();
  const { user } = useUser();
  const access = useAssistantAccess();
  const insets = useSafeAreaInsets();
  const allowed = access.isSuccess && access.data.allowed;
  const assistant = useAssistant(user?.userid, allowed, !!access.data?.aiAvailable, async () => {
    // Join any access check already started when this screen gained focus.
    const current = await access.refetch({ cancelRefetch: false, throwOnError: true });
    return current.isSuccess && current.data.allowed;
  });
  const { plan, busy, typing, text, error, edit, run } = assistant;
  const mode = useVoiceMode(assistant);
  const level = useVoiceLevel(allowed && !typing && assistant.visible && mode === 'listening');
  const fullScreen =
    allowed &&
    !typing &&
    (!plan || busy || (plan.kind === 'music' && plan.songs.length === 1 && !plan.filters.playlist));
  const playback = (index?: number) => {
    if (plan?.kind !== 'music') return;
    const current = usePlayerStore.getState().currentSong?.id;
    const target = index === undefined ? current : plan.songs[index]?.id;
    if (!target) return;
    void run(async () => {
      const player = usePlayerStore.getState();
      if (index === undefined && player.currentSong?.id !== target) return;
      if (player.currentSong?.id === target) control(player.isPlaying ? 'pause' : 'resume');
      else if (index !== undefined) play(plan.songs, index);
      assistant.complete(assistant.answer);
    }, 'playback');
  };
  const toggle = () => {
    assistant.cancel();
    assistant.setTyping(!typing);
  };
  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      {allowed && !typing && <VoiceAura level={level} mode={mode} active={assistant.visible} />}
      <StackHeader
        title={typing || !allowed ? 'Ask SyncVibe' : undefined}
        right={
          busy ? (
            <HeaderOrb label='Cancel request' icon='close' onPress={assistant.cancel} />
          ) : allowed ? (
            <>
              {!typing && <PrivacyInfo aiAvailable={access.data.aiAvailable} />}
              <HeaderOrb
                label={typing ? 'Voice mode' : 'Type a request'}
                icon={typing ? 'mic-outline' : 'keypad-outline'}
                onPress={toggle}
              />
            </>
          ) : undefined
        }
      />
      <KeyboardAwareScrollView
        keyboardShouldPersistTaps='handled'
        contentContainerStyle={[
          styles.body,
          fullScreen && styles.center,
          { paddingBottom: insets.bottom + (fullScreen ? 64 : 24) },
        ]}
      >
        {access.isPending ? (
          <ActivityIndicator color={colors.primary} />
        ) : access.isError ? (
          <Button title='Retry access check' onPress={() => void access.refetch()} />
        ) : !allowed ? (
          <Text style={{ color: colors.foreground }}>Available to admins only.</Text>
        ) : (
          <>
            {typing ? (
              <>
                <Input
                  labelText='Your request'
                  placeholder='Ask SyncVibe'
                  maxLength={300}
                  value={text}
                  onChangeText={edit}
                  editable={!busy}
                  returnKeyType='go'
                  onSubmitEditing={assistant.submit}
                />
                <View style={styles.row}>
                  <View style={styles.flex}>
                    <Button
                      title='Continue'
                      disabled={busy || !text.trim()}
                      onPress={assistant.submit}
                    />
                  </View>
                  <PrivacyInfo aiAvailable={access.data.aiAvailable} />
                </View>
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
              </>
            ) : (
              <VoicePanel
                level={level}
                assistant={assistant}
                mode={mode}
                onToggle={() => playback()}
              />
            )}
            {typing && error && (
              <Text accessibilityLiveRegion='polite' style={{ color: colors.destructive }}>
                {error}
              </Text>
            )}
            {!busy && (
              <>
                {plan?.kind === 'draft' && (
                  <MessagePreview
                    draft={plan}
                    busy={busy}
                    onSend={(person, draft) =>
                      void run(async (active) => {
                        await deliver(person, draft, active);
                        if (active()) edit('');
                      }, 'sending')
                    }
                  />
                )}
                {plan?.kind === 'music' && (
                  <MusicPreview
                    music={plan}
                    busy={busy}
                    onPlay={playback}
                    onAsk={assistant.speak}
                    onSave={(name, alsoPlay) =>
                      void run(async (active) => {
                        await save(name, plan.songs);
                        if (!active()) return;
                        edit('');
                        assistant.complete('Saved ' + name);
                        if (alsoPlay) play(plan.songs);
                      }, 'saving')
                    }
                  />
                )}
              </>
            )}
          </>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}
const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { paddingHorizontal: 20, gap: 16, paddingTop: 12 },
  center: { flexGrow: 1, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
