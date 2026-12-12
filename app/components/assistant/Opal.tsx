import { memo, useEffect } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';
import { CachedImage } from '@/components/ui/CachedImage';
import { mosaicOf } from '@/components/music/detail/format';
import { alpha } from '@/lib/color';
import { CONTENT_IN, EASE_IN_OUT } from '@/lib/motion';
import { typography } from '@/theme/typography';
import type { Song } from '@/types/song';

const textures = {
  music: require('../../assets/assistant/music.webp'),
  playlist: require('../../assets/assistant/playlist.webp'),
  message: require('../../assets/assistant/message.webp'),
};
export type Palette = keyof typeof textures;

const Disc = memo(function Disc({
  palette,
  animate,
  cover,
  size,
}: {
  palette: Palette;
  animate: boolean;
  cover?: string;
  size: number;
}) {
  const { colors } = useTheme();
  const reduce = useReducedMotion();
  const rotation = useSharedValue(0);
  const breath = useSharedValue(0);
  useEffect(() => {
    if (!animate || reduce) return;
    rotation.set(0);
    rotation.set(withRepeat(withTiming(360, { duration: 19000, easing: Easing.linear }), -1));
    breath.set(withRepeat(withTiming(1, { duration: 1450, easing: EASE_IN_OUT }), -1, true));
    return () => {
      cancelAnimation(rotation);
      cancelAnimation(breath);
    };
  }, [animate, reduce, rotation, breath]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: rotation.get() + 'deg' }] }));
  const float = useAnimatedStyle(() => ({
    transform: [{ translateY: -6 * breath.get() }, { scale: 0.98 + 0.05 * breath.get() }],
  }));
  return (
    <Animated.View
      style={[
        styles.center,
        { width: size, height: size, borderRadius: size / 2, overflow: 'hidden' },
        float,
      ]}
      accessible={false}
    >
      {/* The grooves and specular highlight stay fixed while the marbled layer turns. */}
      <Animated.View style={[styles.layer, spin]}>
        <CachedImage
          source={textures[palette]}
          style={styles.layer}
          transition={reduce ? 0 : 150}
        />
      </Animated.View>
      <CachedImage source={require('../../assets/assistant/glass.png')} style={styles.layer} />
      <View
        style={[
          styles.label,
          { backgroundColor: alpha(colors.background, 0.86), borderColor: colors.hairline },
        ]}
      >
        <View style={[styles.hole, { backgroundColor: colors.foreground }]} />
      </View>
      {cover && (
        <Animated.View entering={CONTENT_IN} style={styles.cover}>
          <CachedImage source={cover} style={styles.layer} />
        </Animated.View>
      )}
    </Animated.View>
  );
});

function Bars({ active }: { active: boolean }) {
  const { colors } = useTheme();
  const level = useSharedValue(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!active || reduce) return;
    level.set(
      withRepeat(withTiming(1, { duration: 420, easing: Easing.inOut(Easing.sin) }), -1, true)
    );
    return () => cancelAnimation(level);
  }, [active, reduce, level]);
  const a = useAnimatedStyle(() => ({ transform: [{ scaleY: 1 - 0.6 * level.get() }] }));
  const b = useAnimatedStyle(() => ({ transform: [{ scaleY: 0.5 + 0.5 * level.get() }] }));
  return (
    <View style={styles.bars}>
      {[8, 16, 19, 16, 8].map((height, i) => (
        <Animated.View
          key={i}
          style={[styles.bar, { height, backgroundColor: colors.foreground }, i % 2 ? a : b]}
        />
      ))}
    </View>
  );
}

export const VoiceStatus = memo(function VoiceStatus({
  listening,
  animate,
  caption,
}: {
  listening: boolean;
  animate: boolean;
  caption: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.status}>
      {listening && <Bars active={animate} />}
      <Text
        accessibilityLiveRegion='polite'
        style={[styles.caption, { color: colors.mutedForeground }]}
      >
        {caption}
      </Text>
    </View>
  );
});

export function Opal({
  palette,
  animate,
  text,
  songs,
  done,
}: {
  palette: Palette;
  animate: boolean;
  text: string;
  songs?: Song[];
  done: boolean;
}) {
  const { colors } = useTheme();
  const { height, width } = useWindowDimensions();
  const size = Math.min(216, width * 0.62, height * 0.31);
  const covers = mosaicOf(songs ?? []).slice(0, 3);
  const match = text.match(/^(.+?) (by .+|called .+)$/i);
  return (
    <View style={styles.container}>
      <View style={[styles.center, { height: Math.max(size + 32, Math.min(height * 0.42, 380)) }]}>
        <Disc
          size={size}
          palette={palette}
          animate={animate}
          cover={done ? covers[0] : undefined}
        />
      </View>
      <Text style={[styles.words, { color: colors.foreground }]}>
        {match ? match[1] : text}
        {match && <Text style={styles.artist}>{'\n' + match[2]}</Text>}
      </Text>
      {covers.length > 1 && (
        <Animated.View entering={CONTENT_IN} style={styles.stack}>
          {covers.map((uri, i) => (
            <CachedImage
              key={uri}
              source={uri}
              style={[
                styles.art,
                {
                  borderColor: colors.background,
                  transform: [{ rotate: (i - (covers.length - 1) / 2) * 10 + 'deg' }],
                },
              ]}
            />
          ))}
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', gap: 8, paddingBottom: 12 },
  center: { alignItems: 'center', justifyContent: 'center' },
  layer: { position: 'absolute', width: '100%', height: '100%' },
  label: {
    width: '23%',
    aspectRatio: 1,
    borderRadius: 100,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  hole: { width: 8, height: 8, borderRadius: 4 },
  cover: {
    position: 'absolute',
    width: '41%',
    aspectRatio: 1,
    borderRadius: 100,
    overflow: 'hidden',
  },
  status: {
    flexShrink: 1,
    paddingLeft: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 24,
  },
  caption: { flexShrink: 1, fontWeight: '500', fontSize: 15 },
  bars: { flexDirection: 'row', gap: 2, alignItems: 'center' },
  bar: { width: 2.5, borderRadius: 2 },
  words: {
    ...typography.displayMd,
    textAlign: 'center',
  },
  artist: typography.headingMd,
  stack: { flexDirection: 'row', marginTop: 16, paddingVertical: 5 },
  art: { height: 62, width: 62, borderRadius: 10, borderWidth: 2, marginHorizontal: -6 },
});
