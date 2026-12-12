import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { CachedImage } from '@/components/ui/CachedImage';
import { useTheme } from '@/context/ThemeContext';
import { useAppActive } from '@/hooks/useAppActive';

// One rotating rim keeps the header light even while the list underneath scrolls.
const spin = {
  animationName: {
    '0%': { transform: [{ rotate: '0deg' }] },
    '100%': { transform: [{ rotate: '360deg' }] },
  },
  animationDuration: 9000,
  animationTimingFunction: 'linear',
  animationIterationCount: 'infinite',
} as const;

export const HaloIcon = memo(function HaloIcon() {
  const focused = useIsFocused();
  const active = useAppActive();
  const reduced = useReducedMotion();
  const { colors, theme } = useTheme();
  return (
    <View pointerEvents='none' style={styles.art}>
      <View
        style={[
          styles.core,
          { backgroundColor: theme === 'light' ? colors.foreground : colors.background },
        ]}
      />
      <CachedImage
        source={require('../../assets/assistant/halo-mesh-a.webp')}
        transition={0}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View style={[StyleSheet.absoluteFill, focused && active && !reduced && spin]}>
        <CachedImage
          source={require('../../assets/assistant/halo-rim-a.webp')}
          transition={0}
          style={StyleSheet.absoluteFill}
        />
        <CachedImage
          source={require('../../assets/assistant/halo-rim-b.webp')}
          transition={0}
          style={styles.accent}
        />
      </Animated.View>
    </View>
  );
});

// The transparent margins hold the glow around a 30pt disc.
const styles = StyleSheet.create({
  art: { width: 50, height: 50, alignItems: 'center', justifyContent: 'center' },
  core: { width: 29, height: 29, borderRadius: 15 },
  accent: { ...StyleSheet.absoluteFill, opacity: 0.7 },
});
