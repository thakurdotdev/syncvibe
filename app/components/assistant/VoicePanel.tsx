import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion, type SharedValue } from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';
import { typography } from '@/theme/typography';
import { usePlayerStore } from '@/stores/playerStore';
import type { useAssistant } from '@/lib/assistant/useAssistant';
import { Halo, type Mode } from './Halo';

type Assistant = ReturnType<typeof useAssistant>;
const captions = {
  idle: '',
  finishing: 'Thinking',
  starting: 'Getting ready',
  listening: 'Listening',
  thinking: 'Thinking',
  saving: 'Saving playlist',
  choices: 'Choose a recipient',
  choosing: 'Say a name or number',
  readback: 'Confirm message',
  confirming: 'Say “send” or “cancel”',
  sending: 'Sending',
  done: 'SyncVibe',
};
export function useVoiceMode({ plan, phase, busy, error }: Assistant): Mode {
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
  if (phase === 'listening' || phase === 'choosing' || phase === 'confirming') return 'listening';
  if (busy) return 'working';
  return playback ?? 'idle';
}

const reveal = FadeInDown.duration(180).withInitialValues({ transform: [{ translateY: 6 }] });
export function VoicePanel({
  assistant,
  level,
  mode,
  onToggle,
}: {
  assistant: Assistant;
  level: SharedValue<number>;
  mode: Mode;
  onToggle: () => void;
}) {
  const { colors } = useTheme();
  const reduce = useReducedMotion();
  const { plan, phase, answer, busy, text, error, finishListening, speak } = assistant;
  const playback = mode === 'playing' || mode === 'paused';
  const result = !!plan && !busy;
  const music = result && plan.kind === 'music';
  const status = error
    ? 'Try again'
    : playback
      ? mode === 'playing'
        ? 'Now playing'
        : 'Paused'
      : music
        ? 'Your selection'
        : result
          ? plan.kind === 'draft'
            ? 'Review message'
            : 'Review room action'
          : captions[phase];
  const mix =
    music && plan.songs.length > 1
      ? plan.filters.playlist ||
        [plan.filters.mood, ...plan.filters.artists].filter(Boolean).join(' · ') ||
        plan.songs.length + ' songs'
      : '';
  const prompt =
    error ||
    (result
      ? mix
      : phase === 'starting'
        ? '…'
        : answer || text || (busy ? '…' : 'What would you like to do?'));
  const action = playback ? onToggle : busy ? finishListening : speak;
  const label = playback
    ? mode === 'playing'
      ? 'Pause playback'
      : 'Resume playback'
    : finishListening
      ? 'Finish listening'
      : busy
        ? status
        : 'Start listening';
  const hint = finishListening
    ? 'Tap to finish'
    : !busy && !result
      ? error || answer || text
        ? 'Tap to ask again'
        : 'Tap to speak'
      : null;
  return (
    <View style={styles.voice}>
      <Halo
        mode={mode}
        level={level}
        compact={result}
        active={assistant.visible}
        onPress={action}
        label={label}
      />
      <Animated.View
        key={mode}
        entering={reduce ? undefined : reveal}
        style={[styles.copy, !result && styles.transcript]}
        accessibilityLiveRegion='polite'
      >
        {!!status && (
          <Text style={[styles.status, { color: colors.mutedForeground }]}>{status}</Text>
        )}
        {!!prompt && (
          <Text
            numberOfLines={mix && !error ? 2 : undefined}
            style={[
              styles.prompt,
              error || mix ? styles.small : null,
              { color: colors.foreground },
            ]}
          >
            {prompt}
          </Text>
        )}
        {!!hint && (
          <Text style={[typography.bodyMd, { color: colors.mutedForeground }]}>{hint}</Text>
        )}
      </Animated.View>
    </View>
  );
}
const styles = StyleSheet.create({
  voice: { alignItems: 'center', gap: 12 },
  transcript: { minHeight: 96 },
  copy: { alignItems: 'center', maxWidth: 360, gap: 8 },
  status: {
    ...typography.labelSm,
    textTransform: 'uppercase',
    letterSpacing: 1.65,
    textAlign: 'center',
  },
  prompt: { ...typography.displayMd, fontSize: 26, lineHeight: 33, textAlign: 'center' },
  small: { ...typography.headingLg },
});
