import { memo, useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';
import { alpha } from '@/lib/color';
import { voiceGlow } from '@/theme/color';
import { voice } from '@/modules/assistant-voice';

export function useVoiceLevel(listening: boolean) {
  const reduce = useReducedMotion();
  const level = useSharedValue(0);
  useEffect(() => {
    if (!listening || reduce || !voice) return;
    const sub = voice.addListener('level', ({ value }) =>
      level.set(withTiming(value, { duration: 120 }))
    );
    return () => {
      sub.remove();
      level.set(0);
    };
  }, [listening, reduce, level]);
  return level;
}

// Keep the listening cue local to the bottom edge. Only the mic responds to audio levels.
export const VoiceAura = memo(function VoiceAura({ listening }: { listening: boolean }) {
  const { theme } = useTheme();
  const reduce = useReducedMotion();
  const edge = voiceGlow.live[1];
  return (
    <Animated.View
      pointerEvents='none'
      style={[styles.glow, !reduce && fade, { opacity: listening ? 1 : 0 }]}
    >
      <LinearGradient
        colors={[alpha(edge, 0), alpha(edge, theme === 'dark' ? 0.16 : 0.1)]}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
});
const fade = {
  transitionProperty: 'opacity',
  transitionDuration: 140,
  transitionTimingFunction: 'ease-out',
} as const;
const styles = StyleSheet.create({
  glow: { position: 'absolute', bottom: 0, left: 0, right: 0, height: '23%' },
});
