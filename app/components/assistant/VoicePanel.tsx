import { useEffect, useState } from 'react';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  useReducedMotion,
} from 'react-native-reanimated';
import Feather from '@expo/vector-icons/Feather';
import { CachedImage } from '@/components/ui/CachedImage';
import { artistsLine, coverOf } from '@/components/music/detail/format';
import { Button } from '@/components/ui/button';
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

const layout = LinearTransition.duration(210);
const enter = FadeInDown.duration(190);
const fade = FadeIn.duration(160);
const exit = FadeOut.duration(150);

function Status({
  phase,
  mode,
  review,
  done,
}: {
  phase: Assistant['phase'];
  mode: Mode;
  review: string;
  done?: Assistant['receipt'];
}) {
  const { colors } = useTheme();
  const [waiting, setWaiting] = useState(false);
  const working = mode === 'working';
  useEffect(() => {
    if (!working) return;
    const timer = setTimeout(() => setWaiting(true), 3200);
    return () => clearTimeout(timer);
  }, [phase, working]);
  const later: Partial<typeof captions> = {
    thinking: 'Still working on your request',
    finishing: 'Putting the words together',
    resolving: 'Looking for a good match',
    playback: 'Waiting for your player',
    sending: 'Waiting for chat',
    saving: 'Waiting for your library',
  };
  const detail = working && waiting ? later[phase] || captions[phase] : captions[phase];
  const label =
    mode === 'listening'
      ? phase === 'listening'
        ? 'Listening'
        : 'Listening · ' + detail
      : working
        ? phase === 'thinking' && !waiting
          ? 'Working'
          : 'Working · ' + detail
        : mode === 'error'
          ? 'Try again'
          : review || done || 'Tap to speak';
  return (
    <Animated.Text
      key={label}
      entering={fade}
      accessibilityLiveRegion='polite'
      style={[styles.status, { color: colors.mutedForeground }]}
    >
      {label}
    </Animated.Text>
  );
}

export function ResultIcon({ assistant }: { assistant: Assistant }) {
  const { colors } = useTheme();
  const { destination, plan } = assistant;
  const current = usePlayerStore((s) => (destination === 'player' ? s.currentSong : null));
  const song = plan?.kind === 'music' ? plan.songs[0] : current;
  const uri = coverOf(song?.image, 1);
  return (
    <View style={[styles.icon, { backgroundColor: colors.raised }]}>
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
  transition: { resultRef, original, close },
}: {
  assistant: Assistant;
  level: SharedValue<number>;
  mode: Mode;
  onToggle: () => void;
  transition: ReturnType<typeof useVoiceTransition>;
}) {
  const { colors } = useTheme();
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
  const status =
    review && !busy
      ? plan.kind === 'playlist_choice'
        ? 'Choose a playlist'
        : plan.kind === 'change'
          ? 'Review change'
          : plan.kind === 'draft'
            ? 'Review message'
            : plan.kind === 'music'
              ? playback
                ? mode === 'playing'
                  ? 'Now playing'
                  : 'Paused'
                : 'Your selection'
              : 'Review room action'
      : '';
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
  const command = text || (!busy && !response && !review ? 'What would you like to do?' : '');
  const hasResult = !!response || review || !!preview || steps.length > 1;
  return (
    <Animated.View layout={layout} style={styles.voice}>
      <Animated.View layout={layout}>
        <Halo
          mode={mode}
          level={level}
          compact={false}
          active={assistant.visible}
          onPress={action}
          label={label}
        />
      </Animated.View>
      <Animated.View layout={layout} style={styles.copy}>
        {command ? (
          <Animated.Text
            layout={layout}
            entering={reduce ? undefined : enter}
            style={[
              styles.prompt,
              command.length > 46 && styles.small,
              { color: colors.foreground },
            ]}
            numberOfLines={busy ? 3 : undefined}
          >
            {command}
          </Animated.Text>
        ) : null}
        <Status
          key={phase}
          phase={phase}
          mode={mode}
          review={status}
          done={phase === 'done' && !assistant.question ? assistant.receipt : undefined}
        />
      </Animated.View>
      {hasResult && (
        <Animated.View
          entering={reduce ? undefined : enter}
          exiting={exit}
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
          {(preview || response) && (
            <Animated.View
              layout={layout}
              entering={fade}
              accessibilityLiveRegion='polite'
              style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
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
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
  },
  icon: {
    height: 56,
    width: 56,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 16,
  },
  copy: { alignItems: 'center', maxWidth: 360, gap: 8, minHeight: 72, justifyContent: 'center' },
  status: {
    ...typography.labelSm,
    letterSpacing: 0.3,
    textAlign: 'center',
  },
  prompt: { ...typography.displayMd, fontSize: 26, lineHeight: 33, textAlign: 'center' },
  small: { ...typography.headingLg },
});
