import { memo, type ComponentProps } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CachedImage } from '@/components/ui/CachedImage';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';

// The dots and bloom are baked into transparent textures. Only transforms and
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
  layer(require('../../assets/assistant/halo-mesh-a.webp'), -16000, 3800, 0.32, 0.96),
  layer(require('../../assets/assistant/halo-mesh-b.webp'), 23000, 3800, 0.8, 0.1),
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
const sweep = {
  animationDuration: 1600,
  animationName: {
    '0%': { transform: [{ rotate: '0deg' }, { scale: 1 }] },
    '50%': { transform: [{ rotate: '180deg' }, { scale: 0.9 }] },
    '100%': { transform: [{ rotate: '360deg' }, { scale: 1 }] },
  },
};
const loops = {
  animationTimingFunction: 'ease-in-out',
  animationIterationCount: 'infinite',
} as const;

type Mode = 'idle' | 'listening' | 'working' | 'playing' | 'paused';
const icons = { idle: 'mic-outline', playing: 'pause', paused: 'play' } as const;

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
  label,
  onPress,
}: {
  mode: Mode;
  active: boolean;
  label: string;
  onPress?: () => void;
}) {
  const { colors, theme } = useTheme();
  const { height, width } = useWindowDimensions();
  const size = Math.min(230, width * 0.63, height * 0.3);
  const reduce = useReducedMotion();
  const animate = active && !reduce;
  const motion =
    mode === 'working' ? sweep : mode === 'listening' || mode === 'playing' ? pulse : breathe;
  const icon = mode === 'listening' || mode === 'working' ? null : icons[mode];
  return (
    <View style={[styles.stage, { height: size * 1.37 }]}>
      <PressableScale
        disabled={!onPress}
        onPress={onPress}
        accessibilityRole={onPress ? 'button' : 'image'}
        accessibilityLabel={label}
        style={[styles.target, { width: size, height: size }]}
      >
        <Animated.View
          pointerEvents='none'
          style={[styles.art, animate && loops, animate && motion]}
        >
          {theme === 'light' && (
            <View style={[styles.core, { backgroundColor: colors.foreground }]} />
          )}
          <Artwork animate={animate} />
        </Animated.View>
        <Animated.View pointerEvents='none' style={[!reduce && fade, { opacity: icon ? 1 : 0 }]}>
          <Ionicons
            name={icon ?? 'mic-outline'}
            size={32}
            color={theme === 'light' ? colors.background : colors.foreground}
          />
        </Animated.View>
      </PressableScale>
    </View>
  );
});
const fade = {
  transitionProperty: 'opacity',
  transitionDuration: 180,
  transitionTimingFunction: 'ease-out',
} as const;
const styles = StyleSheet.create({
  stage: { alignItems: 'center', justifyContent: 'center' },
  target: { alignItems: 'center', justifyContent: 'center', borderRadius: 150 },
  art: {
    position: 'absolute',
    width: '166%',
    height: '166%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  core: { width: '58%', height: '58%', borderRadius: 200 },
});
