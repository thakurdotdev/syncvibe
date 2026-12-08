import { EASE_OUT } from '@/lib/motion';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';

const TIMING = { easing: EASE_OUT, reduceMotion: ReduceMotion.System } as const;
const APPEAR = { ...TIMING, duration: 120 };
const RISE = { ...TIMING, duration: 800 };
const FADE = { ...TIMING, duration: 250 };

const FloatingEmoji = React.memo(function FloatingEmoji({ emoji }: { emoji: string }) {
  const reduceMotion = useReducedMotion();
  const [{ right, sway, rotation }] = useState(() => ({
    right: 66 + Math.random() * 22,
    sway: -12 + Math.random() * 24,
    rotation: `${((Math.random() - 0.5) * 20).toFixed(1)}deg`,
  }));

  const flight = useSharedValue(0);
  const scale = useSharedValue(reduceMotion ? 1 : 0.95);
  const opacity = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (reduceMotion) return;
    scale.set(withTiming(1, APPEAR));
    flight.set(withTiming(1, RISE));
    opacity.set(withSequence(withTiming(1, APPEAR), withDelay(430, withTiming(0, FADE))));
  }, [reduceMotion, scale, flight, opacity]);

  const animatedStyle = useAnimatedStyle(() => {
    const progress = flight.get();
    return {
      transform: [
        { translateY: -180 * progress },
        { translateX: sway * progress },
        { scale: scale.get() },
        { rotate: reduceMotion ? '0deg' : rotation },
      ],
      opacity: opacity.get(),
    };
  });

  return (
    <Animated.View style={[styles.floatingEmoji, { right }, animatedStyle]}>
      <Text style={styles.emojiText} allowFontScaling={false} numberOfLines={1}>
        {emoji}
      </Text>
    </Animated.View>
  );
});

export const FloatingReactions: React.FC = () => {
  const reactions = useGroupSessionStore((s) => s.floatingReactions);

  if (reactions.length === 0) return null;

  return (
    <View
      style={styles.container}
      pointerEvents='none'
      importantForAccessibility='no-hide-descendants'
      accessibilityElementsHidden
    >
      {reactions.map((r) => (
        <FloatingEmoji key={r.id} emoji={r.emoji} />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
  },
  floatingEmoji: {
    position: 'absolute',
    bottom: 8,
    maxWidth: 56,
  },
  emojiText: {
    fontSize: 30,
    lineHeight: 38,
  },
});
