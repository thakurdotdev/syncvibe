import { useLayoutEffect, useState } from 'react';
import Animated, {
  FadeIn,
  interpolateColor,
  ZoomIn,
  ZoomOut,
  FadeInDown,
  FadeOut,
  LinearTransition,
  useReducedMotion,
} from 'react-native-reanimated';
import Feather from '@expo/vector-icons/Feather';
import { CachedImage } from '@/components/ui/CachedImage';
import { artistsLine, coverOf } from '@/components/music/detail/format';
import { Button, VoiceSurface } from './VoiceControls';
import { scheduleVoiceFeedback } from '@/lib/assistant/voiceFeedback';
import { voiceGlow } from '@/theme/color';
import { EASE_OUT } from '@/lib/motion';
import type { useVoiceTransition } from './useVoiceTransition';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';
import { typography } from '@/theme/typography';
import { usePlayerStore } from '@/stores/playerStore';
import type { useAssistant } from '@/lib/assistant/useAssistant';
import { Halo, type Mode } from './Halo';

type Assistant = ReturnType<typeof useAssistant>;
const captions = {
  idle: '',
  finishing: 'Finishing up',
  starting: 'Getting ready',
  listening: 'Listening',
  thinking: 'Working on it',
  resolving: 'Finding music…',
  playback: 'Updating your player',
  saving: 'Saving your playlist',
  asking: 'One question',
  choices: 'Choose a recipient',
  choosing: 'Say a name or number',
  readback: 'Confirm message',
  confirming: 'Say “send” or “cancel”',
  sending: 'Sending',
  done: '',
};
export function useVoiceMode({ plan, phase, busy, error, success }: Assistant): Mode {
  const playback = usePlayerStore((s) => {
    if (
      phase !== 'done' ||
      plan?.kind !== 'music' ||
      s.activePlayerMode === 'group' ||
      !plan.songs.some((song) => song.id === s.currentSong?.id)
    )
      return null;
    return s.isPlaying ? 'playing' : 'paused';
  });
  if (error) return 'error';
  if (success) return 'success';
  if (phase === 'listening' || phase === 'choosing' || phase === 'confirming') return 'listening';
  if (busy) return 'working';
  return playback ?? 'idle';
}

const layout = LinearTransition.duration(210).easing(EASE_OUT);
const enter = FadeInDown.duration(190);
const fade = FadeIn.duration(160);
const exit = FadeOut.duration(150);

function useFeedback(working: boolean) {
  const [stage, setStage] = useState<'dots' | 'hint' | null>(null);
  useLayoutEffect(() => {
    if (working) return scheduleVoiceFeedback(setStage);
  }, [working]);
  if (!working && stage !== null) setStage(null);
  return working ? stage : null;
}

function statusFor(phase: Assistant['phase'], mode: Mode, hint: boolean) {
  if (phase === 'choosing' || phase === 'confirming' || phase === 'choices' || phase === 'readback')
    return captions[phase];
  if (mode === 'working' && hint) return captions[phase];
  return '';
}

const sleeveEnter = ZoomIn.duration(230).easing(EASE_OUT);
const shrink = ZoomOut.duration(150).easing(EASE_OUT);
const discSlide = {
  animationName: {
    '0%': { transform: [{ translateX: 0 }, { rotate: '-35deg' }] },
    '100%': { transform: [{ translateX: 42 }, { rotate: '0deg' }] },
  },
  animationDuration: 250,
  animationTimingFunction: 'ease-out',
  animationFillMode: 'forwards',
} as const;

function recordSong({ success, destination, plan, answer, steps }: Assistant) {
  if (!success || destination !== 'player' || plan?.kind !== 'music' || steps.length > 1)
    return null;
  const song = plan.songs[0];
  return song && answer === 'Playing ' + song.name && coverOf(song.image, 1) ? song : null;
}

export function ResultIcon({ assistant }: { assistant: Assistant }) {
  const { colors } = useTheme();
  const { destination, plan } = assistant;
  const current = usePlayerStore((s) => (destination === 'player' ? s.currentSong : null));
  const song = plan?.kind === 'music' ? plan.songs[0] : current;
  const record = recordSong(assistant);
  const uri = coverOf(song?.image, record ? 2 : 1);
  return (
    <View style={[styles.icon, record && styles.cover, { backgroundColor: colors.raised }]}>
      {uri ? (
        <CachedImage source={{ uri }} style={StyleSheet.absoluteFill} />
      ) : (
        <Feather
          size={24}
          color={colors.foreground}
          name={destination === 'library' ? 'bookmark' : destination === 'room' ? 'users' : 'check'}
        />
      )}
    </View>
  );
}

export function VoicePanel({
  assistant,
  level,
  mode,
  onToggle,
  transition: { resultRef, original, close, returnOrb },
}: {
  assistant: Assistant;
  level: SharedValue<number>;
  mode: Mode;
  onToggle: () => void;
  transition: ReturnType<typeof useVoiceTransition>;
}) {
  const { colors, theme } = useTheme();
  const reduce = useReducedMotion();
  const {
    plan,
    phase,
    answer,
    busy,
    text,
    error,
    finishListening,
    speak,
    success,
    steps,
    sending,
  } = assistant;
  const playback = mode === 'playing' || mode === 'paused';
  const review = !!plan && assistant.showReview && !success;
  const feedback = useFeedback(mode === 'working');
  const record = recordSong(assistant);
  const status =
    statusFor(phase, mode, feedback === 'hint') ||
    (playback
      ? mode === 'playing'
        ? 'Now playing'
        : 'Paused'
      : phase === 'done' && !success && !assistant.question && !review && !error
        ? assistant.receipt
        : '');
  const action = success ? assistant.stay : playback ? onToggle : busy ? finishListening : speak;
  const label = success
    ? 'Keep assistant open'
    : playback
      ? mode === 'playing'
        ? 'Pause playback'
        : 'Resume playback'
      : finishListening
        ? 'Finish listening'
        : busy
          ? captions[phase]
          : 'Start listening';
  const current = usePlayerStore((s) =>
    success && assistant.destination === 'player' ? s.currentSong : null
  );
  const song = success && plan?.kind === 'music' ? plan.songs[0] : current;
  const preview = phase === 'sending' ? sending : null;
  const response = error || assistant.question || answer;
  const duplicateTitle = !!song && response === 'Playing ' + song.name;
  const command = record?.name || (returnOrb ? response : success ? '' : text);
  const tone = interpolateColor(0.18, [0, 1], [colors.foreground, voiceGlow.live[1]]);
  const compact = returnOrb || review || !!response || steps.length > 1;
  const detail = record ? artistsLine(record, true) : status;
  const hasResult = !!response || review || !!preview || steps.length > 1;
  return (
    <Animated.View layout={layout} style={styles.voice}>
      {record ? (
        <Animated.View key='sleeve' entering={reduce ? undefined : sleeveEnter} layout={layout}>
          <Pressable
            accessibilityRole='button'
            accessibilityLabel={label}
            onPress={action}
            style={styles.sleeve}
          >
            <Animated.View
              style={[
                styles.disc,
                {
                  backgroundColor: theme === 'dark' ? colors.raised : colors.foreground,
                  borderColor: colors.mutedForeground,
                },
                !reduce && discSlide,
              ]}
            >
              <View style={[styles.groove, { borderColor: colors.mutedForeground }]}>
                <View style={[styles.center, { backgroundColor: tone }]} />
              </View>
            </Animated.View>
            <Animated.View ref={resultRef} collapsable={false} style={original}>
              <ResultIcon assistant={assistant} />
            </Animated.View>
          </Pressable>
        </Animated.View>
      ) : (
        <Animated.View key='orb' layout={layout} exiting={reduce ? undefined : shrink}>
          <Animated.View
            ref={returnOrb ? resultRef : undefined}
            collapsable={false}
            style={returnOrb ? original : undefined}
          >
            <Halo
              mode={mode}
              level={level}
              compact={compact}
              pending={mode === 'working' && !feedback}
              active={assistant.visible}
              onPress={action}
              label={label}
            />
          </Animated.View>
        </Animated.View>
      )}
      <Animated.View layout={layout} style={[styles.copy, !compact && styles.listeningCopy]}>
        {command ? (
          <Animated.Text
            layout={layout}
            entering={reduce ? undefined : enter}
            style={[styles.prompt, command.length > 46 && styles.small, { color: tone }]}
            selectable={returnOrb}
            accessibilityLiveRegion={success ? 'polite' : 'none'}
            numberOfLines={busy ? 3 : undefined}
          >
            {command}
          </Animated.Text>
        ) : null}
        {detail ? (
          <Animated.Text
            key={detail}
            entering={reduce ? undefined : fade}
            accessibilityLiveRegion='polite'
            style={[styles.status, { color: colors.mutedForeground }]}
          >
            {detail}
          </Animated.Text>
        ) : null}
      </Animated.View>
      {hasResult && (
        <Animated.View
          entering={reduce ? undefined : enter}
          exiting={reduce ? undefined : exit}
          layout={layout}
          style={styles.results}
        >
          {steps.length > 1 && (
            <View style={styles.checklist}>
              {steps.map((step) => (
                <View
                  key={step.label}
                  style={styles.row}
                  accessible
                  accessibilityLabel={step.label + (step.done ? ', done' : ', pending')}
                >
                  <Feather
                    name={step.done ? 'check-circle' : 'circle'}
                    size={16}
                    color={step.done ? colors.foreground : colors.mutedForeground}
                  />
                  <Text
                    style={[
                      typography.bodyMd,
                      { color: step.done ? colors.foreground : colors.mutedForeground },
                    ]}
                  >
                    {step.label}
                  </Text>
                </View>
              ))}
            </View>
          )}
          {!record && !returnOrb && (preview || response) && (
            <Animated.View
              layout={layout}
              entering={reduce ? undefined : fade}
              accessibilityLiveRegion='polite'
              style={styles.full}
            >
              <VoiceSurface>
                <View style={styles.card}>
                  {success && (
                    <Animated.View collapsable={false} ref={resultRef} style={original}>
                      <ResultIcon assistant={assistant} />
                    </Animated.View>
                  )}
                  <View style={styles.details}>
                    {(preview || song) && (
                      <Text
                        style={[typography.headingLg, { color: colors.foreground }]}
                        numberOfLines={2}
                      >
                        {preview ? 'To ' + preview.recipient : song?.name}
                      </Text>
                    )}
                    {song && (
                      <Text style={[typography.bodyMd, { color: colors.mutedForeground }]}>
                        {artistsLine(song, true)}
                      </Text>
                    )}
                    {!duplicateTitle && (
                      <Text selectable style={[typography.bodyMd, { color: colors.foreground }]}>
                        {preview?.body || response}
                      </Text>
                    )}
                  </View>
                </View>
              </VoiceSurface>
            </Animated.View>
          )}
          {success && (
            <Pressable accessibilityRole='button' onPress={assistant.stay} style={styles.stay}>
              <Text style={[typography.bodyMd, { color: colors.mutedForeground }]}>Keep open</Text>
            </Pressable>
          )}
          {review && plan.kind === 'playlist_choice' && !busy && (
            <Text style={[typography.bodyMd, { color: colors.mutedForeground }]}>
              Tap a playlist or say its number.
            </Text>
          )}
          {!busy && (error || assistant.question) && (
            <View style={styles.row}>
              <Button title={error ? 'Try again' : 'Answer'} onPress={speak} />
              <Button variant='ghost' title='Cancel' onPress={close} />
            </View>
          )}
        </Animated.View>
      )}
    </Animated.View>
  );
}
const styles = StyleSheet.create({
  full: { width: '100%' },
  sleeve: { paddingRight: 42, marginVertical: 18, justifyContent: 'center' },
  cover: { width: 144, height: 144, borderRadius: 10 },
  disc: {
    position: 'absolute',
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ translateX: 42 }],
  },
  groove: {
    width: 116,
    height: 116,
    borderRadius: 58,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { width: 42, height: 42, borderRadius: 21 },
  stay: { minHeight: 48, paddingHorizontal: 20, justifyContent: 'center' },
  voice: { alignItems: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checklist: { gap: 8, alignSelf: 'center', paddingVertical: 8 },
  results: { width: '100%', maxWidth: 390, alignItems: 'center', gap: 8 },
  details: { flex: 1, gap: 4 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    padding: 16,
  },
  icon: {
    height: 56,
    width: 56,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 16,
  },
  copy: { alignItems: 'center', maxWidth: 360, gap: 8, justifyContent: 'center' },
  listeningCopy: { minHeight: 72 },
  status: {
    ...typography.labelSm,
    letterSpacing: 0.3,
    textAlign: 'center',
  },
  prompt: { ...typography.displayMd, fontSize: 26, lineHeight: 33, textAlign: 'center' },
  small: { ...typography.headingLg },
});
