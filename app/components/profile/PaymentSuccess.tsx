import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeInDown,
  ZoomIn,
  FadeIn,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  cancelAnimation,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/context/ThemeContext';
import { EASE_OUT } from '@/lib/motion';
import { proArtwork as art } from '@/theme/color';
import { Vinyl } from './ProSleeve';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const DRAW_START = 320;
const DRAW_TIME = 340;
const CONFIRMED = DRAW_START + DRAW_TIME;

function SuccessMark() {
  const reduced = useReducedMotion();
  const drawn = useSharedValue(reduced ? 1 : 0);
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    drawn.set(
      withDelay(DRAW_START, withTiming(1, { duration: DRAW_TIME, easing: Easing.out(Easing.quad) }))
    );
    pulse.set(withDelay(CONFIRMED, withTiming(1, { duration: 420, easing: EASE_OUT })));
    return () => {
      cancelAnimation(drawn);
      cancelAnimation(pulse);
    };
  }, [drawn, pulse, reduced]);
  const stroke = useAnimatedProps(() => ({
    strokeDashoffset: 54 * (1 - drawn.get()),
    strokeOpacity: drawn.get() > 0 ? 1 : 0,
  }));
  const ripple = useAnimatedStyle(() => ({
    opacity: pulse.get() > 0 ? 1 - pulse.get() : 0,
    transform: [{ scale: 1 + pulse.get() * 0.95 }],
  }));
  return (
    <Animated.View entering={ZoomIn.delay(150).duration(240).easing(EASE_OUT)} style={styles.check}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.ring, ripple]} />
      <Svg width={54} height={54} viewBox='0 0 54 54'>
        <AnimatedPath
          d='M 9 27 L 21 39 L 45 15'
          fill='none'
          stroke={art.paper}
          strokeWidth={6}
          strokeLinecap='round'
          strokeLinejoin='round'
          strokeDasharray={[54, 54]}
          animatedProps={stroke}
        />
      </Svg>
    </Animated.View>
  );
}

export function PaymentSuccess({
  price,
  test,
  status,
  onDone,
}: {
  price: number;
  test: boolean;
  status: string;
  onDone: () => void;
}) {
  const { colors: c } = useTheme();
  const inset = useSafeAreaInsets();
  return (
    <Modal visible onRequestClose={onDone} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: art.paper }}>
        <ScrollView
          contentContainerStyle={[
            styles.page,
            { paddingTop: inset.top + 26, paddingBottom: inset.bottom + 24 },
          ]}
        >
          <Text style={styles.label}>SYNCVIBE PRO</Text>
          <View style={styles.center}>
            <View style={styles.disc}>
              <Confetti />
              <Animated.View entering={ZoomIn.duration(280).easing(EASE_OUT)} style={styles.disc}>
                <Vinyl size={190} />
                <SuccessMark />
              </Animated.View>
            </View>
            <Animated.View
              entering={FadeInDown.delay(CONFIRMED).duration(280).easing(EASE_OUT)}
              accessibilityLiveRegion='polite'
            >
              <Text style={styles.title}>Welcome to Pro!</Text>
              <Text style={styles.copy}>
                {test ? 'Test successful · No money charged' : 'Payment successful'}
              </Text>
            </Animated.View>
          </View>
          <Animated.View
            entering={FadeIn.delay(CONFIRMED + 140).duration(240)}
            style={[styles.receipt, { backgroundColor: c.card }]}
          >
            <View style={styles.row}>
              <Text style={[styles.bold, { color: c.foreground }]}>Annual plan</Text>
              <Text style={[styles.bold, { color: c.foreground }]}>
                {test ? 'Test mode' : `₹${price} paid`}
              </Text>
            </View>
            <Text style={{ color: c.mutedForeground }}>{status}</Text>
            <Button
              title='View my benefits'
              size='lg'
              style={{ marginTop: 12, borderRadius: 32 }}
              onPress={onDone}
            />
          </Animated.View>
        </ScrollView>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  page: { flexGrow: 1, paddingHorizontal: 20 },
  label: { textAlign: 'center', letterSpacing: 2, fontWeight: '900', color: art.ink },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 40, gap: 30 },
  disc: { alignItems: 'center', justifyContent: 'center' },
  ring: { borderWidth: 2, borderRadius: 39, borderColor: art.paper },
  check: {
    position: 'absolute',
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: art.enamel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 35,
    fontWeight: '900',
    letterSpacing: -1.4,
    textAlign: 'center',
    color: art.ink,
  },
  copy: { fontSize: 17, textAlign: 'center', marginTop: 8, color: art.ink },
  receipt: { padding: 20, borderRadius: 24, gap: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  bold: { fontWeight: '700', fontSize: 18 },
});

function Confetti() {
  const progress = useSharedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    progress.set(withDelay(CONFIRMED, withTiming(1, { duration: 1550, easing: Easing.linear })));
    return () => cancelAnimation(progress);
  }, [progress, reduced]);
  if (reduced) return null;
  return (
    <View pointerEvents='none' accessible={false} style={[StyleSheet.absoluteFill, styles.disc]}>
      {Array.from({ length: 36 }, (_, i) => (
        <Piece key={i} index={i} progress={progress} />
      ))}
    </View>
  );
}

function Piece({ index: i, progress }: { index: number; progress: SharedValue<number> }) {
  const side = i % 2 ? 1 : -1;
  const speed = 85 + ((i * 47) % 110);
  const lift = 120 + ((i * 73) % 300);
  const motion = useAnimatedStyle(() => {
    const t = progress.get();
    // Horizontal drag slows the spread while gravity brings each piece back down.
    return {
      opacity: Math.min(1, t * 20, (1 - t) * 4),
      transform: [
        { translateX: side * (55 + speed * (1 - (1 - t) ** 3)) },
        { translateY: -lift * t + 310 * t * t - 36 },
        { rotate: i * 37 + side * t * 480 + 'deg' },
        { scaleX: Math.cos(i + t * 12) },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          width: 7,
          height: i % 3 ? 14 : 7,
          borderRadius: i % 3 ? 1 : 5,
          backgroundColor: art.foil[Math.floor(i / 2) % 4],
        },
        motion,
      ]}
    />
  );
}
