import { useEffect, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  useReducedMotion,
  useSharedValue,
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Feather from '@expo/vector-icons/Feather';
import { observeHandoff, type Handoff } from '@/lib/assistant/motion';
import { useTheme } from '@/context/ThemeContext';
import { typography } from '@/theme/typography';
import { EASE_OUT } from '@/lib/motion';

export default function VoiceHandoff() {
  const { colors } = useTheme();
  const { height, width } = useWindowDimensions();
  const reduce = useReducedMotion();
  const [item, setItem] = useState<Handoff | null>(null);
  const t = useSharedValue(0);
  useEffect(
    () =>
      observeHandoff((value) => {
        if (reduce) return;
        setItem(value);
        t.set(0);
        const clear = () => setItem((current) => (current === value ? null : current));
        t.set(
          withTiming(1, { duration: 270, easing: EASE_OUT }, (finished) => {
            if (finished) scheduleOnRN(clear);
          })
        );
      }),
    [t, reduce]
  );
  const sending = !!item && 'recipient' in item;
  const backdrop = useAnimatedStyle(() => ({
    opacity: 1 - t.get(),
    transform: [{ scale: 1 + t.get() * 0.07 }],
  }));
  const card = useAnimatedStyle(() => {
    const p = t.get();
    return {
      opacity: Math.min(1, (1 - p) * 4),
      transform: [
        { translateY: height * (sending ? 0.32 : -0.38) * p },
        { translateX: sending ? width * p * 0.23 : 0 },
        { scale: 1 - p * (sending ? 0.55 : 0.25) },
      ],
    };
  });
  if (!item) return null;
  if ('disc' in item) {
    const { x, y, width: size } = item.disc;
    return (
      <Animated.View
        pointerEvents='none'
        importantForAccessibility='no-hide-descendants'
        style={[
          styles.badge,
          {
            left: x,
            top: y,
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: colors.foreground,
          },
          backdrop,
        ]}
      >
        <Feather name='check' size={20} color={colors.background} />
      </Animated.View>
    );
  }
  return (
    <View
      pointerEvents='none'
      importantForAccessibility='no-hide-descendants'
      style={styles.overlay}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }, backdrop]}
      />
      <Animated.View style={[styles.card, { backgroundColor: colors.card }, card]}>
        <Text numberOfLines={1} style={[typography.headingLg, { color: colors.foreground }]}>
          {'recipient' in item ? 'To ' + item.recipient : item.room}
        </Text>
        {'body' in item && (
          <Text numberOfLines={2} style={[typography.bodyMd, { color: colors.mutedForeground }]}>
            {item.body}
          </Text>
        )}
      </Animated.View>
    </View>
  );
}
const styles = StyleSheet.create({
  badge: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  card: { width: '84%', maxWidth: 390, gap: 4, borderRadius: 22, padding: 16 },
});
