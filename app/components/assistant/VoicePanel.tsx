import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { typography } from '@/theme/typography';
import { Button } from '@/components/ui/button';
import { usePlayerStore } from '@/stores/playerStore';
import { control } from '@/lib/assistant/actions';
import type { useAssistant } from '@/lib/assistant/useAssistant';
import { Halo } from './Halo';

const captions = {
  idle: 'Tap the orb to speak',
  finishing: 'Finishing…',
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

export function VoicePanel({
  assistant,
  info,
}: {
  assistant: ReturnType<typeof useAssistant>;
  info: ReactNode;
}) {
  const { colors } = useTheme();
  const { plan, phase, answer, busy, text, error, run } = assistant;
  const song = usePlayerStore((s) => (s.activePlayerMode === 'group' ? null : s.currentSong));
  const playing = usePlayerStore((s) => s.isPlaying);
  const playback =
    phase === 'done' &&
    plan?.kind === 'music' &&
    song &&
    plan.songs.some((item) => item.id === song.id)
      ? song
      : null;
  const listening = phase === 'listening' || phase === 'choosing' || phase === 'confirming';
  const mode = playback
    ? playing
      ? 'playing'
      : 'paused'
    : listening
      ? 'listening'
      : busy
        ? 'working'
        : 'idle';
  const status = playback ? (playing ? 'Now playing' : 'Paused') : captions[phase];
  const prompt =
    playback?.name ||
    (phase !== 'idle' && answer) ||
    text ||
    (listening ? 'Go ahead…' : busy ? '' : 'What should I play?');
  const example = 'Play romantic songs by Arijit Singh';
  const showExample = !text && !answer && !busy && !error;
  const hint =
    playback?.subtitle ||
    (assistant.finishListening
      ? 'Tap the orb to finish'
      : showExample
        ? 'Try “' + example + '”'
        : null);
  const togglePlayback = () =>
    void run(async (active) => {
      if (!active() || !playback || usePlayerStore.getState().currentSong?.id !== playback.id)
        return;
      control(playing ? 'pause' : 'resume');
      assistant.complete(answer);
    });
  const orbAction = playback ? togglePlayback : busy ? assistant.finishListening : assistant.speak;
  const orbLabel = playback
    ? playing
      ? 'Pause playback'
      : 'Resume playback'
    : assistant.finishListening
      ? 'Finish listening'
      : busy
        ? status
        : 'Start listening';
  return (
    <View style={styles.voice}>
      <Halo mode={mode} active={assistant.visible} onPress={orbAction} label={orbLabel} />
      <View style={styles.status}>
        {listening && <View style={[styles.dot, { backgroundColor: colors.live }]} />}
        <Text
          accessibilityLiveRegion='polite'
          style={[typography.labelMd, { color: colors.mutedForeground }]}
        >
          {status}
        </Text>
      </View>
      <Text style={[styles.prompt, { color: colors.foreground }]}>{prompt}</Text>
      {hint && <Text style={[styles.hint, { color: colors.mutedForeground }]}>{hint}</Text>}
      <View style={styles.actions}>
        <Button
          variant='secondary'
          style={styles.action}
          title={busy ? 'Cancel' : showExample ? 'Try example' : 'Ask again'}
          icon={
            <Feather
              name={busy ? 'x' : showExample ? 'play' : 'mic'}
              size={17}
              color={colors.secondaryForeground}
            />
          }
          onPress={
            busy
              ? assistant.cancel
              : showExample
                ? () => assistant.submitText(example)
                : assistant.speak
          }
        />
        {!busy && <View style={styles.info}>{info}</View>}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  voice: { alignItems: 'center', gap: 12 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { height: 7, width: 7, borderRadius: 4 },
  prompt: { ...typography.displayMd, textAlign: 'center' },
  hint: { ...typography.bodyMd, textAlign: 'center', maxWidth: 300 },
  actions: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    paddingHorizontal: 44,
  },
  action: { borderRadius: 28, paddingHorizontal: 22 },
  info: { position: 'absolute', right: 0 },
});
