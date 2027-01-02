import { useEffect } from 'react';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { proArtwork as art } from '@/theme/color';

import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient as Shine, Stop } from 'react-native-svg';

export function ProSleeve({ active }: { active: boolean }) {
  return (
    <View style={styles.sleeve}>
      <Animated.View style={styles.record}>
        <Vinyl />
      </Animated.View>
      <Text style={styles.label}>{active ? 'PRO ACTIVE' : 'SYNCVIBE PRO'}</Text>
      <Text adjustsFontSizeToFit numberOfLines={2} style={styles.title}>
        {active ? 'You’re on\nPro.' : 'More room.\nMore music.'}
      </Text>
    </View>
  );
}
const styles = StyleSheet.create({
  sleeve: {
    backgroundColor: art.orange,
    borderRadius: 24,
    overflow: 'hidden',
    padding: 20,
    minHeight: 188,
    justifyContent: 'space-between',
  },
  record: { position: 'absolute', left: '64%', top: -33 },
  label: { color: art.ink, fontSize: 12, fontWeight: '900', letterSpacing: 1.6 },
  title: {
    color: art.ink,
    fontSize: 34,
    lineHeight: 36,
    fontWeight: '900',
    letterSpacing: -1.6,
    width: '69%',
  },
});

export function Vinyl({ size = 254 }: { size?: number }) {
  const angle = useSharedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    angle.set(withRepeat(withTiming(360, { duration: 24000, easing: Easing.linear }), -1));
    return () => cancelAnimation(angle);
  }, [angle, reduced]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: angle.get() + 'deg' }] }));
  return (
    <Animated.View style={[{ width: size, height: size }, spin]} pointerEvents='none'>
      {' '}
      <Svg width={size} height={size} viewBox='0 0 254 254' accessible={false}>
        <Defs>
          <Shine id='vinyl' x1='0%' y1='0%' x2='100%' y2='100%'>
            {[
              art.ink,
              art.ink,
              art.reflection,
              art.ink,
              art.ink,
              art.reflection,
              art.ink,
              art.ink,
            ].map((color, i) => (
              <Stop key={i} offset={i / 7} stopColor={color} />
            ))}
          </Shine>
        </Defs>
        <Circle cx={127} cy={127} r={126} fill='url(#vinyl)' />
        {Array.from({ length: 34 }, (_, i) => (
          <Circle
            key={i}
            cx={127}
            cy={127}
            r={48 + i * 2.25}
            fill='none'
            stroke={art.ink}
            strokeWidth={i % 8 === 0 ? 2 : 0.8}
            opacity={0.65}
          />
        ))}
        <Circle cx={127} cy={127} r={43} fill={art.orange} />
        <Circle cx={127} cy={127} r={35} fill={art.paper} />
        <Circle cx={127} cy={127} r={6} fill={art.ink} />
      </Svg>
    </Animated.View>
  );
}
