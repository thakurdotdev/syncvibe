import { memo, type ComponentProps } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  useAnimatedStyle,
  type SharedValue,
  useReducedMotion,
} from 'react-native-reanimated';
import { OrbSurface } from './OrbSurface';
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

export type Mode = 'success' | 'idle' | 'listening' | 'working' | 'playing' | 'paused' | 'error';
const icons = {
  success: 'checkmark',
  idle: 'mic-outline',
  error: 'mic-off-outline',
  paused: 'play',
  playing: 'pause',
  working: 'ellipsis-horizontal',
} as const;
const pulse = {
  animationName: {
    '0%': { opacity: 0.5, transform: [{ translateY: 0 }] },
    '35%': { opacity: 1, transform: [{ translateY: -3 }] },
    '70%': { opacity: 0.5, transform: [{ translateY: 0 }] },
    '100%': { opacity: 0.5, transform: [{ translateY: 0 }] },
  },
  animationDuration: 940,
  animationIterationCount: 'infinite',
  animationTimingFunction: 'ease-in-out',
} as const;
const resize = {
  transitionProperty: 'transform',
  transitionDuration: 210,
  transitionTimingFunction: 'ease-out',
} as const;
const bars = [12, 22, 30, 22, 12];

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
  pending,
  label,
  onPress,
}: {
  mode: Mode;
  active: boolean;
  level: SharedValue<number>;
  compact: boolean;
  pending: boolean;
  label: string;
  onPress?: () => void;
}) {
  const { colors, theme } = useTheme();
  const { height, width } = useWindowDimensions();
  const full = Math.min(208, width * 0.51, height * 0.27);
  const size = compact ? Math.min(120, width * 0.34, height * 0.18) : full;
  const reduce = useReducedMotion();
  const thinking = mode === 'working' && !pending;
  const listening = mode === 'listening';
  const animate = active && !reduce && (listening || mode === 'working');
  const ink = theme === 'light' ? colors.background : colors.foreground;
  const energy = useAnimatedStyle(() => ({ transform: [{ scale: 1 + level.get() * 0.035 }] }));
  const amplitude = useAnimatedStyle(() => ({
    transform: [{ scaleY: pending ? 0.55 : listening && animate ? 0.55 + level.get() * 0.85 : 1 }],
  }));
  return (
    <View style={[styles.stage, { height: size * (compact ? 1.18 : 1.32) }]}>
      <PressableScale
        disabled={!onPress}
        onPress={onPress}
        accessibilityRole={onPress ? 'button' : 'image'}
        accessibilityLabel={label}
        style={[styles.target, { width: size, height: size }]}
      >
        <Animated.View pointerEvents='none' style={[styles.center, energy]}>
          <Animated.View
            style={[
              styles.art,
              { width: full * 1.66, height: full * 1.66, transform: [{ scale: size / full }] },
              !reduce && resize,
            ]}
          >
            <View
              style={[
                styles.core,
                {
                  backgroundColor: theme === 'light' ? colors.foreground : colors.background,
                  borderColor: colors.mutedForeground,
                  borderWidth: mode === 'error' ? 2 : 0,
                },
              ]}
            >
              <OrbSurface thinking={thinking} muted={mode === 'error'} />
            </View>
            {mode !== 'error' && <Artwork animate={animate} />}
          </Animated.View>
          {thinking ? (
            <View style={styles.bars}>
              {[0, 150, 300].map((delay) => (
                <Animated.View
                  key={delay}
                  style={[
                    styles.dot,
                    { backgroundColor: ink },
                    animate && pulse,
                    animate && { animationDelay: delay },
                  ]}
                />
              ))}
            </View>
          ) : listening || pending ? (
            <Animated.View style={[styles.bars, amplitude]}>
              {bars.map((height, index) => (
                <View key={index} style={[styles.bar, { height, backgroundColor: ink }]} />
              ))}
            </Animated.View>
          ) : (
            <Ionicons name={icons[mode]} size={compact ? 26 : 36} color={ink} />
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  core: { width: '58%', height: '58%', borderRadius: 200 },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  bar: { width: 5, borderRadius: 3 },
});
