import { router, useNavigation } from 'expo-router';
import { useEffect, useLayoutEffect, useState } from 'react';
import { SettingsRow as ProfileRow } from '@/components/profile/SettingsGroup';
import { SettingsGroup, SettingsRow } from '@/components/assistant/VoiceControls';
import { RoomPreview } from '@/components/assistant/RoomPreview';
import SwipeableModal from '@/components/SwipeableModal';
import { SheetLayout } from '@/components/security/SheetLayout';
import { HeaderIconButton, HeaderOrb, StackHeader } from '@/components/ui/AppHeader';
import { RequestComposer } from '@/components/assistant/RequestComposer';
import { MessagePreview, MusicPreview } from '@/components/assistant/Preview';
import { Halo } from '@/components/assistant/Halo';
import { VoiceAura, useVoiceLevel } from '@/components/assistant/VoiceAura';
import { usePlayerStore } from '@/stores/playerStore';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useVoiceTransition } from '@/components/assistant/useVoiceTransition';
import { ResultIcon, VoicePanel, useVoiceMode } from '@/components/assistant/VoicePanel';
import Toggle from '@/components/ui/Toggle';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { useAssistantAccess, useAssistantMode } from '@/lib/assistant/access';
import { control, deliver, playSelection, save } from '@/lib/assistant/actions';
import { scheduleDismissal } from '@/lib/assistant/dismissal';
import { discardVoiceRequest } from '@/lib/assistant/speech';
import { useAssistant } from '@/lib/assistant/useAssistant';
import {
  AccessibilityInfo,
  AppState,
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function AssistantScreen() {
  const { colors } = useTheme();
  const { user } = useUser();
  const access = useAssistantAccess();
  const insets = useSafeAreaInsets();
  const allowed = access.allowed;
  useEffect(() => {
    if (!access.isPending && !allowed) discardVoiceRequest();
  }, [access.isPending, allowed]);
  const preference = useAssistantMode(access.data?.ownerMode);
  const [info, setInfo] = useState(false);
  const available = allowed && !!access.data?.agentAvailable;
  const managesAssistant = user?.adminPermissions?.includes('assistant.manage');
  const agent = available && preference.enabled;
  const ready = allowed && (!available || !preference.loading);
  const privacy = (
    <HeaderIconButton
      icon='information-circle-outline'
      label='Assistant mode and privacy'
      tone='plain'
      onPress={() => setInfo(true)}
    />
  );
  const assistant = useAssistant(
    user?.userid,
    { allowed, ready },
    !!access.data?.aiAvailable,
    agent,
    agent && access.data?.ownerMode === true,
    async () => {
      // Join any access check already started when this screen gained focus.
      const current = await access.refetch({ cancelRefetch: false, throwOnError: true });
      return current.isSuccess && current.data.allowed;
    }
  );
  const { plan, busy, typing, edit, run, success } = assistant;
  const showReview = assistant.showReview && !success;
  const navigation = useNavigation();
  const transition = useVoiceTransition(assistant, info);
  const { close } = transition;
  const dismiss = success && assistant.visible && !info && ready;
  useLayoutEffect(() => {
    if (!dismiss) return;
    return scheduleDismissal(
      assistant.answer,
      (ms) => AccessibilityInfo.getRecommendedTimeoutMillis(ms),
      () => navigation.isFocused() && AppState.currentState === 'active' && router.canGoBack(),
      close
    );
  }, [dismiss, navigation, assistant.answer, close]);
  const mode = useVoiceMode(assistant);
  const listening = allowed && !typing && assistant.visible && !info && mode === 'listening';
  const level = useVoiceLevel(listening);
  const fullScreen =
    allowed &&
    !typing &&
    (!showReview || (plan?.kind === 'music' && plan.songs.length === 1 && !plan.filters.playlist));
  const voiceOnly = busy && !typing && !showReview;
  const playback = (index?: number) => {
    if (plan?.kind !== 'music') return;
    const current = usePlayerStore.getState().currentSong?.id;
    const target = index === undefined ? current : plan.songs[index]?.id;
    if (!target) return;
    void run(async () => {
      const player = usePlayerStore.getState();
      if (index === undefined && player.currentSong?.id !== target) return;
      if (player.currentSong?.id === target) control(player.isPlaying ? 'pause' : 'resume');
      else if (index !== undefined) await playSelection(plan, index);
      assistant.complete(assistant.answer);
    }, 'playback');
  };
  const toggle = () => {
    if (assistant.question) assistant.edit('');
    else if (typing) assistant.cancel();
    else assistant.edit(assistant.text);
    assistant.setTyping(!typing);
  };
  return (
    <View style={styles.flex}>
      <Animated.View
        style={[
          styles.flex,
          { backgroundColor: colors.background, overflow: 'hidden' },
          transition.surface,
        ]}
      >
        {allowed && !typing && <VoiceAura listening={listening} />}
        <StackHeader
          onBack={close}
          title={!allowed || typing ? 'Ask SyncVibe' : undefined}
          leading={
            voiceOnly ? (
              <HeaderOrb label='Cancel and close assistant' icon='close' onPress={close} />
            ) : undefined
          }
          right={
            success || voiceOnly ? undefined : busy ? (
              <HeaderOrb label='Cancel request' icon='close' onPress={assistant.cancel} />
            ) : allowed ? (
              <>
                {privacy}
                <HeaderOrb
                  label={typing ? 'Voice mode' : 'Type a request'}
                  icon={typing ? 'mic-outline' : 'keypad-outline'}
                  onPress={toggle}
                />
              </>
            ) : undefined
          }
        />
        {typing && allowed ? (
          <RequestComposer assistant={assistant} agent={agent} />
        ) : (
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
            ) : access.isError && !allowed ? (
              <Button title='Retry access check' onPress={() => void access.refetch()} />
            ) : !allowed ? (
              <Text style={{ color: colors.foreground }}>Available to admins only.</Text>
            ) : (
              <>
                <VoicePanel
                  level={level}
                  transition={transition}
                  assistant={assistant}
                  mode={mode}
                  onToggle={() => playback()}
                />
                {showReview && (
                  <Animated.View
                    entering={FadeIn.duration(180)}
                    layout={LinearTransition.duration(200)}
                    pointerEvents={busy ? 'none' : 'auto'}
                    importantForAccessibility={busy ? 'no-hide-descendants' : 'auto'}
                  >
                    {plan?.kind === 'playlist_choice' && (
                      <SettingsGroup
                        card
                        title={
                          plan.request.action === 'queue'
                            ? 'Add to queue'
                            : plan.request.action === 'shuffle'
                              ? 'Shuffle playlist'
                              : 'Play playlist'
                        }
                      >
                        {plan.matches.map((item, index) => (
                          <SettingsRow
                            key={item.id}
                            icon='music'
                            label={index + 1 + '. ' + item.name}
                            detail={[
                              item.songCount + (item.songCount === 1 ? ' song' : ' songs'),
                              item.previewSongs?.[0]?.name,
                              new Date(item.createdat).toLocaleDateString(),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                            onPress={() => assistant.choosePlaylist(plan, item.id)}
                          />
                        ))}
                      </SettingsGroup>
                    )}
                    {plan?.kind === 'change' && (
                      <SettingsGroup title={plan.label} card>
                        <SettingsRow
                          icon='check'
                          label={plan.button}
                          onPress={() => assistant.confirmChange(plan)}
                        />
                        <SettingsRow icon='x' label='Cancel' onPress={assistant.cancel} />
                      </SettingsGroup>
                    )}
                    {plan &&
                      plan.kind !== 'change' &&
                      plan.kind !== 'playlist_choice' &&
                      plan.kind !== 'music' &&
                      plan.kind !== 'draft' && <RoomPreview plan={plan} assistant={assistant} />}
                    {plan?.kind === 'draft' && (
                      <MessagePreview
                        draft={plan}
                        busy={busy}
                        onSend={(person, draft) =>
                          void run(async (active) => {
                            assistant.setSending({
                              recipient: person.name,
                              body: draft.song?.name || draft.body,
                            });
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
                            await save(name, plan.songs, active);
                            if (!active()) return;
                            edit('');
                            assistant.rememberMusic(plan, alsoPlay, name);
                            if (alsoPlay) {
                              await playSelection(plan);
                              assistant.complete('Saved ' + name);
                            } else assistant.succeeded('Saved ' + name, 'library');
                          }, 'saving')
                        }
                      />
                    )}
                  </Animated.View>
                )}
              </>
            )}
          </KeyboardAwareScrollView>
        )}
      </Animated.View>
      {success && (
        <Animated.View
          pointerEvents='none'
          accessible={false}
          importantForAccessibility='no-hide-descendants'
          style={[{ position: 'absolute' }, transition.flying]}
        >
          {transition.returnOrb ? (
            <Halo
              active={false}
              compact
              mode='success'
              pending={false}
              level={level}
              label='Done'
            />
          ) : (
            <ResultIcon assistant={assistant} />
          )}
        </Animated.View>
      )}
      <SwipeableModal
        isVisible={assistant.visible && allowed && info}
        scrollable
        useScrollView
        onClose={() => setInfo(false)}
        maxHeight='85%'
      >
        <SheetLayout
          icon='shield'
          title='Voice and privacy'
          description={[
            'Your phone may process speech online. Compatible phones switch between English and Hindi. Clear spoken messages like “Send I’ll be there soon to Chandan Thakur” can send immediately to the most recent chat with that exact full name if you’ve messaged them in the past 30 days. Uncertain messages open for review. Check the recipient and edit the text before sending.',
            'Ask a follow-up by tapping the orb again. Your last music selection and queue reference stay in memory for 10 minutes, even after the orb closes. Say “start over”, background the app or sign out to clear it. The assistant may ask one follow-up and listen for your reply.',
            'Named routines keep music filters and an optional sleep timer on this phone for your account. Say “Remember this as my driving routine”, “Driving mode” or “Forget my driving routine”.',
            agent && access.data?.ownerMode
              ? 'Owner mode can share relevant music history, preferences, playlist names, chat partner names, room members, queue and device labels with Groq on request. It never shares chat history text. It can send clearly dictated messages to verified recent chats without asking first. It may read uncertain wording aloud for confirmation.'
              : null,
            agent
              ? 'AI assistant actions are on. Full spoken and typed requests, including names and message drafts, can go to Groq. Avoid including private details.'
              : access.data?.aiAvailable
                ? 'Basic mode shares music keywords, masked references and public catalog details with Groq.'
                : null,
            available && managesAssistant
              ? 'Change AI assistant actions in Profile → Admin → System.'
              : null,
          ]
            .filter(Boolean)
            .join('\n\n')}
        >
          {available && !managesAssistant && (
            <ProfileRow
              icon='zap'
              label='AI assistant actions'
              detailLines={0}
              detail='Send full requests to Groq on this phone'
              trailing={
                <Toggle
                  accessibilityLabel='Send full assistant requests to Groq'
                  disabled={preference.loading}
                  value={preference.enabled}
                  onValueChange={preference.setEnabled}
                />
              }
            />
          )}
          <Button title='Done' onPress={() => setInfo(false)} />
        </SheetLayout>
      </SwipeableModal>
    </View>
  );
}
const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { paddingHorizontal: 20, gap: 16, paddingTop: 12 },
  center: { flexGrow: 1, justifyContent: 'center' },
});
