import { memo, useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, {
  useReducedMotion,
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';
import { alpha } from '@/lib/color';
import { voiceGlow } from '@/theme/color';
import { voice } from '@/modules/assistant-voice';
import type { Mode } from './Halo';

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
const drift = {
  animationName: {
    from: { transform: [{ translateX: -22 }, { scaleY: 0.9 }] },
    to: { transform: [{ translateX: 22 }, { scaleY: 1.1 }] },
  },
  animationDuration: 3400,
  animationDirection: 'alternate',
  animationTimingFunction: 'ease-in-out',
  animationIterationCount: 'infinite',
} as const;
const fade = {
  transitionProperty: 'opacity',
  transitionDuration: 300,
  transitionTimingFunction: 'ease-out',
} as const;

// Pan the painted light as one layer. The gradients never redraw per audio sample.
export const VoiceAura = memo(function VoiceAura({
  mode,
  level,
  active,
}: {
  mode: Mode;
  level: SharedValue<number>;
  active: boolean;
}) {
  const reduce = useReducedMotion();
  const { theme } = useTheme();
  const thinking = mode === 'working';
  const bright = mode === 'listening' || mode === 'playing';
  const visible = active && (bright || thinking);
  const palette = thinking ? voiceGlow.thinking : voiceGlow.live;
  const edge = palette[1];
  const energy = useAnimatedStyle(() => ({
    opacity: mode === 'listening' ? 0.68 + 0.32 * level.get() : 1,
  }));
  const intensity = mode === 'playing' ? 0.36 : thinking ? 0.55 : 0.68;
  return (
    <Animated.View
      pointerEvents='none'
      style={[
        StyleSheet.absoluteFill,
        styles.clip,
        !reduce && fade,
        { opacity: visible ? intensity : 0 },
      ]}
    >
      <LinearGradient
        colors={[
          alpha(edge, theme === 'dark' ? 0.32 : 0.24),
          alpha(edge, 0),
          alpha(edge, 0),
          alpha(edge, theme === 'dark' ? 0.32 : 0.24),
        ]}
        locations={[0, 0.1, 0.9, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View style={[styles.glow, energy, visible && !reduce && drift]}>
        <Svg width='100%' height='100%' viewBox='0 0 100 100' preserveAspectRatio='none'>
          <Defs>
            {palette.map((color, i) => (
              <RadialGradient
                key={i}
                id={'light' + i}
                cx={[27, 73, 50][i] + '%'}
                cy='100%'
                rx='42%'
                ry={i === 2 ? '58%' : '92%'}
              >
                <Stop offset='0' stopColor={color} stopOpacity={0.95} />
                <Stop offset='0.55' stopColor={color} stopOpacity={0.28} />
                <Stop offset='1' stopColor={color} stopOpacity={0} />
              </RadialGradient>
            ))}
          </Defs>
          {palette.map((_, i) => (
            <Rect key={i} width={100} height={100} fill={'url(#light' + i + ')'} />
          ))}
        </Svg>
      </Animated.View>
    </Animated.View>
  );
});
const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  glow: { position: 'absolute', bottom: '-5%', height: '40%', width: '130%', left: '-15%' },
});
