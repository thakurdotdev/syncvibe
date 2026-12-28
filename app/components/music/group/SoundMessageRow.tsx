import PressableScale from '@/components/ui/PressableScale';
import React, { memo, useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@/context/ThemeContext';
import { Message } from '@/stores/groupMusic/types';
import { soundEffectsManager } from '@/utils/soundEffectsManager';

// Generate a deterministic, realistic waveform pattern based on sound ID/name
const generateWaveform = (str = ''): number[] => {
  const bars: number[] = [];
  let seed = 0;
  for (let i = 0; i < str.length; i++) {
    seed = (seed * 31 + str.charCodeAt(i)) & 0xffffffff;
  }
  for (let i = 0; i < 24; i++) {
    seed = (seed * 1664525 + 1013904223) & 0xffffffff;
    const norm = Math.abs(seed % 100) / 100;
    // Height between 4 and 18 for voice-note waveform bars
    const h = Math.round(4 + norm * 14);
    bars.push(h);
  }
  return bars;
};

interface SoundMessageRowProps {
  title?: React.ReactNode;
  msg: Partial<Pick<Message, 'soundUrl' | 'soundName' | 'message' | 'soundId'>>;
  isOwn: boolean;
}

export const SoundMessageRow: React.FC<SoundMessageRowProps> = memo(({ msg, isOwn, title }) => {
  const { colors } = useTheme();
  const [isPlaying, setIsPlaying] = useState(false);

  const stop = useRef<(() => void) | undefined>(undefined);
  const offset = useRef(0);
  const [progress, setProgress] = useState(0);
  const soundUrl = msg.soundUrl || msg.message;
  const soundName = msg.soundName || msg.message || 'Sound Effect';
  const soundId = msg.soundId || soundName;

  const waveformBars = useMemo(() => generateWaveform(soundId), [soundId]);

  const handleTogglePlay = useCallback(() => {
    if (!soundUrl) return;

    if (isPlaying) {
      stop.current?.();
      setIsPlaying(false);
      return;
    }

    setIsPlaying(true);
    stop.current = soundEffectsManager.playPreview(
      soundUrl,
      () => setIsPlaying(false),
      () => setIsPlaying(false),
      (t, d) => {
        offset.current = t;
        setProgress(d ? t / d : 0);
      },
      offset.current
    );
  }, [isPlaying, soundUrl]);

  useEffect(() => () => stop.current?.(), [soundUrl]);

  return (
    <View style={styles.container}>
      {/* Play/Pause Button */}
      <PressableScale
        onPress={handleTogglePlay}
        accessibilityRole='button'
        accessibilityLabel={(isPlaying ? 'Pause ' : 'Play ') + soundName}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
        style={[
          styles.playBtn,
          {
            backgroundColor: isOwn ? colors.primaryForeground : colors.primary,
          },
        ]}
      >
        <Ionicons
          name={isPlaying ? 'pause' : 'play'}
          size={15}
          color={isOwn ? colors.primary : colors.primaryForeground}
          style={!isPlaying ? { marginLeft: 1.5 } : undefined}
        />
      </PressableScale>

      {/* Waveform & Info */}
      <View style={styles.infoCol}>
        <Text
          style={[
            styles.titleText,
            { color: isOwn ? colors.primaryForeground : colors.foreground },
          ]}
          numberOfLines={1}
        >
          {title ?? soundName}
        </Text>

        {/* Waveform Bars */}
        <PressableScale onPress={handleTogglePlay} style={styles.waveformRow}>
          {waveformBars.map((height, i) => (
            <View
              key={i}
              style={[
                styles.bar,
                {
                  height,
                  backgroundColor:
                    i / waveformBars.length < progress
                      ? isOwn
                        ? colors.primaryForeground
                        : colors.primary
                      : isOwn
                        ? colors.primaryForeground + '50'
                        : colors.foreground + '35',
                },
              ]}
            />
          ))}
        </PressableScale>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 200,
    maxWidth: '100%',
    paddingVertical: 2,
    gap: 10,
  },
  playBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '100%',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 3,
  },
  infoCol: {
    flex: 1,
    justifyContent: 'center',
    gap: 4,
  },
  titleText: {
    fontSize: 12.5,
    fontWeight: '700',
    lineHeight: 16,
  },
  waveformRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 18,
    gap: 2,
  },
  bar: {
    flex: 1,
    maxWidth: 3,
    borderRadius: 2,
  },
});

export default SoundMessageRow;
