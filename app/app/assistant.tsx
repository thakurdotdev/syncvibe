import { useState } from 'react';
import SwipeableModal from '@/components/SwipeableModal';
import { SheetLayout } from '@/components/security/SheetLayout';
import { HeaderIconButton, HeaderOrb, StackHeader } from '@/components/ui/AppHeader';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
import { MessagePreview, MusicPreview } from '@/components/assistant/Preview';
import { Opal, VoiceStatus, type Palette } from '@/components/assistant/Opal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { useAssistantAccess } from '@/lib/assistant/access';
import { deliver, play, save } from '@/lib/assistant/actions';
import { useAssistant } from '@/lib/assistant/useAssistant';
import { Feather } from '@expo/vector-icons';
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
const captions = {
  idle: 'Voice assistant',
  starting: 'Getting ready…',
  listening: 'Listening…',
  thinking: 'Working on it…',
  saving: 'Saving playlist…',
  choices: 'Choose a recipient',
  choosing: 'Say a name or number',
  readback: 'Confirm message',
  confirming: 'Say “send” or “cancel”',
  sending: 'Sending…',
  done: 'SyncVibe',
};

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
              ? 'SyncVibe searches its catalog. For unclear moods, it may send music keywords to Groq.'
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
  const { plan, phase, answer, busy, typing, text, error, edit, run } = assistant;
  const message = plan?.kind === 'draft' || /^(send|share) /i.test(text);
  const palette: Palette = message ? 'message' : /playlist/i.test(text) ? 'playlist' : 'music';
  const listening = phase === 'listening' || phase === 'choosing' || phase === 'confirming';
  const showResult =
    phase === 'choices' ||
    phase === 'choosing' ||
    phase === 'done' ||
    phase === 'readback' ||
    phase === 'confirming' ||
    phase === 'sending';
  const prompt = showResult ? answer : text;
  const toggle = () => {
    assistant.cancel();
    assistant.setTyping(!typing);
  };
  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      <StackHeader
        title={!busy ? 'Voice assistant' : undefined}
        leading={
          busy ? (
            <VoiceStatus
              listening={listening}
              animate={assistant.visible}
              caption={captions[phase]}
            />
          ) : undefined
        }
        right={
          busy ? (
            <HeaderOrb label='Cancel request' icon='close' onPress={assistant.cancel} />
          ) : allowed ? (
            <HeaderOrb
              label={typing ? 'Voice mode' : 'Type a request'}
              icon={typing ? 'mic-outline' : 'keypad-outline'}
              onPress={toggle}
            />
          ) : undefined
        }
      />
      <KeyboardAwareScrollView
        keyboardShouldPersistTaps='handled'
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}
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
              <Opal
                palette={palette}
                animate={assistant.visible && busy}
                text={prompt || (listening ? 'Go ahead…' : busy ? '' : 'What should I play?')}
                songs={plan?.kind === 'music' ? plan.songs : undefined}
                done={phase === 'done'}
              />
            )}
            {error && (
              <Text accessibilityLiveRegion='polite' style={{ color: colors.destructive }}>
                {error}
              </Text>
            )}
            {!busy && (
              <>
                {!typing && (
                  <View style={styles.row}>
                    <View style={styles.flex}>
                      <Button
                        title={text ? 'Ask again' : 'Speak'}
                        icon={<Feather name='mic' size={20} color={colors.primaryForeground} />}
                        onPress={assistant.speak}
                      />
                    </View>
                    <PrivacyInfo aiAvailable={access.data.aiAvailable} />
                  </View>
                )}
                {plan?.kind === 'draft' && (
                  <MessagePreview
                    draft={plan}
                    busy={busy}
                    onSend={(person, draft) =>
                      void run(async (active) => {
                        await deliver(person, draft, active);
                        if (active()) edit('');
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
                        if (!active()) return;
                        edit('');
                        assistant.complete('Saved ' + name);
                        if (alsoPlay) play(plan.songs);
                      })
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
  body: { paddingHorizontal: 20, gap: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
