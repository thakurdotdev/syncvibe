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
  finishing: 'Processing speech…',
  starting: 'Opening microphone…',
  listening: 'Listening',
  thinking: 'Working on it…',
  playback: 'Checking playback',
  saving: 'Saving playlist',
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
  const { plan, phase, answer, busy, text, error, finishListening, speak } = assistant;
  if (mode === 'success') {
    return (
      <View style={styles.voice}>
        <Halo
          mode={mode}
          level={level}
          compact={false}
          active={assistant.visible}
          onPress={assistant.stay}
          label='Keep assistant open'
        />
        <View style={[styles.copy, styles.transcript]} accessibilityLiveRegion='polite'>
          <Text
            style={[
              styles.prompt,
              answer.length > 36 && styles.small,
              { color: colors.foreground },
            ]}
          >
            {answer}
          </Text>
          <Pressable accessibilityRole='button' onPress={assistant.stay} style={styles.stay}>
            <Text style={[typography.bodyMd, { color: colors.mutedForeground }]}>Keep open</Text>
          </Pressable>
        </View>
      </View>
    );
  }
  const playback = mode === 'playing' || mode === 'paused';
  const result = !!plan && assistant.showReview;
  const music = result && plan.kind === 'music';
  const status = error
    ? ''
    : busy
      ? captions[phase]
      : playback
        ? mode === 'playing'
          ? 'Now playing'
          : 'Paused'
        : music
          ? 'Your selection'
          : result
            ? plan.kind === 'change'
              ? 'Review change'
              : plan.kind === 'playlist_choice'
                ? 'Choose a playlist'
                : plan.kind === 'draft'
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
    assistant.question ||
    (busy && answer) ||
    (result
      ? plan.kind === 'draft'
        ? text
        : mix
      : busy
        ? phase === 'starting'
          ? ''
          : answer || text
        : answer || text || 'What would you like to do?');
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
  const hint =
    result && plan.kind === 'playlist_choice' && !busy
      ? 'Tap a playlist or use the mic to say its number.'
      : music && !busy && !error && answer
        ? answer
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
      <View style={[styles.copy, !result && styles.transcript]} accessibilityLiveRegion='polite'>
        {!!status && (
          <Text style={[styles.status, { color: colors.mutedForeground }]}>{status}</Text>
        )}
        {!!prompt && (
          <Text
            numberOfLines={mix && !error ? 2 : phase === 'listening' ? 3 : undefined}
            style={[
              styles.prompt,
              error || mix || prompt.length > 46 ? styles.small : null,
              { color: colors.foreground },
            ]}
          >
            {prompt}
          </Text>
        )}
        {!!hint && (
          <Text style={[typography.bodyMd, { color: colors.mutedForeground }]}>{hint}</Text>
        )}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  stay: { minHeight: 48, paddingHorizontal: 20, justifyContent: 'center' },
  voice: { alignItems: 'center', gap: 8 },
  transcript: { minHeight: 116 },
  copy: { alignItems: 'center', maxWidth: 360, gap: 8 },
  status: {
    ...typography.labelSm,
    letterSpacing: 0.3,
    textAlign: 'center',
  },
  prompt: { ...typography.displayMd, fontSize: 26, lineHeight: 33, textAlign: 'center' },
  small: { ...typography.headingLg },
});
