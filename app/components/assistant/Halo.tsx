import { memo, type ComponentProps } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  useAnimatedStyle,
  type SharedValue,
  useReducedMotion,
} from 'react-native-reanimated';
import { OrbSurface } from './OrbSurface';
import { voiceGlow } from '@/theme/color';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CachedImage } from '@/components/ui/CachedImage';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';

// The rim and glow are baked into transparent textures. Only transforms and
// opacity change on the UI thread, independent of transcript updates.
function layer(
  source: number,
  turn: number,
  glow: number,
  midOpacity: number,
  startOpacity: number
) {
  const pose = (fraction: number, scaleX: number, scaleY: number) => ({
    transform: [{ rotate: Math.sign(turn) * fraction * 360 + 'deg' }, { scaleX }, { scaleY }],
  });
  const motion: ComponentProps<typeof Animated.View>['style'] = {
    animationName: [
      {
        '0%': pose(0, 0.995, 1),
        '25%': pose(0.25, 1.015, 0.977),
        '50%': pose(0.5, 0.975, 1.027),
        '75%': pose(0.75, 1.025, 0.99),
        '100%': pose(1, 0.995, 1),
      },
      {
        '0%': { opacity: startOpacity },
        '50%': { opacity: midOpacity },
        '100%': { opacity: startOpacity },
      },
    ],
    animationDuration: [Math.abs(turn), glow * 2],
    animationTimingFunction: ['linear', 'ease-in-out'],
    animationIterationCount: 'infinite',
  };
  return { source, still: { opacity: startOpacity }, motion };
}
const layers = [
  layer(require('../../assets/assistant/halo-rim-a.webp'), 6800, 2000, 0.7, 1),
  layer(require('../../assets/assistant/halo-rim-b.webp'), -9400, 2600, 1, 0.65),
];

const scale = (scaleX: number, scaleY = scaleX) => ({ transform: [{ scaleX }, { scaleY }] });
const breathe = {
  animationDuration: 4100,
  animationName: { '0%': scale(1), '50%': scale(0.961), '100%': scale(1) },
};
const pulse = {
  animationDuration: 1700,
  animationName: {
    '0%': scale(1),
    '22%': scale(1.075, 1.035),
    '43%': scale(0.99, 1.01),
    '68%': scale(1.04, 1.085),
    '85%': scale(1.02, 0.99),
    '100%': scale(1),
  },
};
const turn = {
  animationName: {
    from: { transform: [{ rotate: '0deg' }] },
    to: { transform: [{ rotate: '360deg' }] },
  },
  animationDuration: 48000,
  animationIterationCount: 'infinite',
  animationTimingFunction: 'linear',
} as const;
const sweep = {
  animationDuration: 5200,
  animationTimingFunction: 'linear',
  animationName: {
    '0%': { transform: [{ rotate: '0deg' }, { scale: 0.96 }] },
    '50%': { transform: [{ rotate: '180deg' }, { scale: 0.89 }] },
    '100%': { transform: [{ rotate: '360deg' }, { scale: 0.96 }] },
  },
} as const;
const loops = {
  animationTimingFunction: 'ease-in-out',
  animationIterationCount: 'infinite',
} as const;
const ripple = {
  animationName: {
    from: { opacity: 0, ...scale(0.25) },
    '40%': { opacity: 0.45 },
    to: { opacity: 0, ...scale(1.15) },
  },
  animationDuration: 1500,
  animationIterationCount: 'infinite',
  animationTimingFunction: 'ease-out',
} as const;
const release = {
  animationName: { from: { opacity: 0.5, ...scale(1) }, to: { opacity: 0, ...scale(1.75) } },
  animationDuration: 1000,
  animationTimingFunction: 'ease-out',
} as const;
const shake = {
  animationName: {
    from: { transform: [{ translateX: 0 }] },
    '20%': { transform: [{ translateX: -6 }] },
    '45%': { transform: [{ translateX: 5 }] },
    '70%': { transform: [{ translateX: -2 }] },
    to: { transform: [{ translateX: 0 }] },
  },
  animationDuration: 300,
} as const;
export type Mode = 'idle' | 'listening' | 'working' | 'playing' | 'paused' | 'error';
const icons = { idle: 'mic-outline', error: 'mic-off-outline', paused: 'play' } as const;
const bars = [16, 29, 36, 25, 17].map((height, i) => ({
  height,
  movement: {
    animationName: { from: { transform: [{ scaleY: 0.32 }] }, to: { transform: [{ scaleY: 1 }] } },
    animationDuration: [370, 260, 410, 315, 385][i]!,
    animationIterationCount: 'infinite',
    animationDirection: 'alternate',
    animationTimingFunction: 'ease-in-out',
  } as const,
}));

const Artwork = memo(function Artwork({ animate }: { animate: boolean }) {
  return layers.map(({ source, still, motion }) => (
    <Animated.View key={source} style={[StyleSheet.absoluteFill, animate ? motion : still]}>
      <CachedImage source={source} transition={0} style={StyleSheet.absoluteFill} />
    </Animated.View>
  ));
});

export const Halo = memo(function Halo({
  mode,
  active,
  level,
  compact,
  label,
  onPress,
}: {
  mode: Mode;
  active: boolean;
  level: SharedValue<number>;
  compact: boolean;
  label: string;
  onPress?: () => void;
}) {
  const { colors, theme } = useTheme();
  const { height, width } = useWindowDimensions();
  const size = compact
    ? Math.min(138, width * 0.37, height * 0.19)
    : Math.min(240, width * 0.55, height * 0.3);
  const reduce = useReducedMotion();
  const animate = active && !reduce;
  const thinking = mode === 'working';
  const meter = mode === 'listening' || mode === 'playing';
  const motion = thinking ? sweep : meter ? pulse : breathe;
  const ink = theme === 'light' ? colors.background : colors.foreground;
  const energy = useAnimatedStyle(() => ({ transform: [{ scale: 1 + level.get() * 0.09 }] }));
  const amplitude = useAnimatedStyle(() => ({
    transform: [{ scaleY: mode === 'listening' && animate ? 0.55 + level.get() * 0.85 : 1 }],
  }));
  return (
    <View style={[styles.stage, { height: size * 1.42 }]}>
      <PressableScale
        disabled={!onPress}
        onPress={onPress}
        accessibilityRole={onPress ? 'button' : 'image'}
        accessibilityLabel={label}
        style={[styles.target, { width: size, height: size }]}
      >
        <Animated.View
          pointerEvents='none'
          style={[styles.center, energy, animate && mode === 'error' && shake]}
        >
          <Animated.View
            style={[
              styles.art,
              animate && mode !== 'error' && loops,
              animate && mode !== 'error' && motion,
            ]}
          >
            <Animated.View
              style={[
                styles.core,
                animate && mode !== 'error' && turn,
                {
                  backgroundColor: theme === 'light' ? colors.foreground : colors.background,
                  borderColor: colors.mutedForeground,
                  borderWidth: mode === 'error' ? 2 : 0,
                },
              ]}
            >
              <OrbSurface thinking={thinking} muted={mode === 'error'} />
            </Animated.View>
            {mode !== 'error' && <Artwork animate={animate} />}
          </Animated.View>
          {thinking &&
            animate &&
            [0, 750].map((delay) => (
              <Animated.View
                key={delay}
                style={[
                  styles.ring,
                  { borderColor: voiceGlow.thinking[2] },
                  ripple,
                  { animationDelay: delay },
                ]}
              />
            ))}
          {mode === 'playing' && animate && (
            <Animated.View style={[styles.ring, { borderColor: voiceGlow.live[1] }, release]} />
          )}
          {meter ? (
            <Animated.View style={[styles.bars, amplitude]}>
              {bars.map(({ height, movement }) => (
                <Animated.View
                  key={height}
                  style={[styles.bar, { height, backgroundColor: ink }, animate && movement]}
                />
              ))}
            </Animated.View>
          ) : (
            !thinking && <Ionicons name={icons[mode]} size={compact ? 26 : 36} color={ink} />
          )}
        </Animated.View>
      </PressableScale>
    </View>
  );
});
const styles = StyleSheet.create({
  stage: { alignItems: 'center', justifyContent: 'center' },
  target: { alignItems: 'center', justifyContent: 'center', borderRadius: 150 },
  center: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  art: {
    position: 'absolute',
    width: '166%',
    height: '166%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  core: { width: '58%', height: '58%', borderRadius: 200 },
  ring: {
    position: 'absolute',
    width: '100%',
    height: '100%',
    borderRadius: 200,
    borderWidth: 2,
    opacity: 0,
  },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  bar: { width: 5, borderRadius: 3 },
});
