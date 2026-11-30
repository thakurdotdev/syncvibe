import { TrackRow } from '@/components/music/detail/TrackRow';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { LIST_PRESS_DELAY, ROW_PRESS_SCALE, SPRING_PRESS } from '@/lib/motion';
import { EDGE_GUARD, SWIPE_ACTIVATE } from '@/lib/swipe';
import { Song } from '@/types/song';
import { convertToHttps } from '@/utils/getHttpsUrls';
import Feather from '@expo/vector-icons/Feather';
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, useMemo } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { CachedImage } from '@/components/ui/CachedImage';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const ACTION_WIDTH = 88;
/** Drag this share of the width to ask about removing, or flick: this far and this fast. */
const ASK_DISTANCE = 0.3;
const ASK_FLICK_DISTANCE = 0.15;
const ASK_FLICK_VELOCITY = 900;
/** Moving back this fast at release means you changed your mind. */
const REVERSE_VELOCITY = 300;

interface PlaylistSongRowProps {
  song: Song;
  index: number;
  /** Plays the playlist from this song. */
  onPlay: (index: number) => void;
  selecting: boolean;
  selected: boolean;
  onToggle: (songId: string) => void;
  /** Asks before removing; `cancel` closes the row again if the answer is no. */
  onRemove: (song: Song, cancel?: () => void) => void;
  /** Held up to be moved to another place on the playlist. */
  lifted?: boolean;
}

/**
 * A song on your own playlist. Swipe left to remove it (the page asks first), hold it to move it
 * (⋯ has its options), or, while selecting, tap to pick it.
 */
export const PlaylistSongRow = memo(function PlaylistSongRow({
  song,
  index,
  onPlay,
  selecting,
  selected,
  onToggle,
  onRemove,
  lifted = false,
}: PlaylistSongRowProps) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const offsetX = useSharedValue(0);

  // The same rules as the queue: a row only moves after a clearly sideways, leftward drag, and
  // any vertical movement first hands the touch to the list, so scrolling never catches a row.
  const swipe = useMemo(() => {
    const close = () => {
      'worklet';
      offsetX.set(withSpring(0, SPRING_PRESS));
    };
    const ask = () => onRemove(song, () => offsetX.set(withSpring(0, SPRING_PRESS)));
    return Gesture.Pan()
      .hitSlop({ left: -EDGE_GUARD, right: -EDGE_GUARD })
      .activeOffsetX(-SWIPE_ACTIVATE)
      .failOffsetX(12)
      .failOffsetY([-14, 14])
      .onUpdate((e) => {
        offsetX.set(Math.max(-width, Math.min(0, e.translationX)));
      })
      .onEnd((e, success) => {
        const distance = -e.translationX;
        const speed = -e.velocityX;
        const commit =
          success &&
          speed > -REVERSE_VELOCITY &&
          (distance >= width * ASK_DISTANCE ||
            (distance >= width * ASK_FLICK_DISTANCE && speed >= ASK_FLICK_VELOCITY));
        if (!commit) {
          close();
          return;
        }
        // Rests open on the red action while the page asks; "Keep it" slides it back.
        offsetX.set(withSpring(-ACTION_WIDTH, SPRING_PRESS));
        scheduleOnRN(ask);
      });
  }, [offsetX, onRemove, song, width]);

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: offsetX.get() }] }));
  const actionStyle = useAnimatedStyle(() => ({
    opacity: interpolate(offsetX.get(), [-ACTION_WIDTH * 0.5, 0], [1, 0], 'clamp'),
  }));

  if (selecting) {
    const cover = song.image?.[1]?.link || song.image?.[0]?.link;
    return (
      <PressableScale
        onPress={() => onToggle(song.id)}
        scaleTo={ROW_PRESS_SCALE}
        unstable_pressDelay={LIST_PRESS_DELAY}
        accessibilityRole='checkbox'
        accessibilityState={{ checked: selected }}
        accessibilityLabel={song.name}
        style={[styles.selectRow, selected && { backgroundColor: `${colors.primary}14` }]}
      >
        <Ionicons
          name={selected ? 'checkmark-circle' : 'ellipse-outline'}
          size={24}
          color={selected ? colors.primary : colors.mutedForeground}
        />
        <CachedImage
          source={{ uri: cover ? convertToHttps(cover) : undefined }}
          style={[styles.cover, { backgroundColor: colors.muted }]}
        />
        <View style={styles.text}>
          <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>
            {song.name}
          </Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
            {song.subtitle || song.artist_map?.artists?.[0]?.name}
          </Text>
        </View>
      </PressableScale>
    );
  }

  return (
    <View>
      <Animated.View style={[styles.actionWrap, actionStyle]} pointerEvents='box-none'>
        <PressableScale
          onPress={() => onRemove(song, () => offsetX.set(withSpring(0, SPRING_PRESS)))}
          accessibilityRole='button'
          accessibilityLabel={`Remove ${song.name} from this playlist`}
          style={[styles.action, { backgroundColor: colors.destructive }]}
        >
          <Feather name='trash-2' size={19} color={colors.destructiveForeground} />
          <Text style={[styles.actionText, { color: colors.destructiveForeground }]}>Remove</Text>
        </PressableScale>
      </Animated.View>
      <GestureDetector gesture={swipe}>
        {/* Clear while held, so only the floating row shows, not a strip of page behind it. */}
        <Animated.View
          style={[{ backgroundColor: lifted ? 'transparent' : colors.background }, rowStyle]}
        >
          <TrackRow
            song={song}
            index={index}
            onPlay={onPlay}
            onRemoveFromPlaylist={() => onRemove(song)}
            lifted={lifted}
          />
        </Animated.View>
      </GestureDetector>
    </View>
  );
});

const styles = StyleSheet.create({
  selectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginHorizontal: 12,
    marginVertical: 1,
    borderRadius: 14,
  },
  cover: { width: 44, height: 44, borderRadius: 7 },
  text: { flex: 1 },
  title: { fontWeight: '600', fontSize: 14.5, letterSpacing: -0.2 },
  subtitle: { fontSize: 12.5, marginTop: 2 },
  actionWrap: { position: 'absolute', top: 0, bottom: 0, right: 0, width: ACTION_WIDTH },
  action: {
    flex: 1,
    marginVertical: 1,
    marginLeft: 8,
    marginRight: 12,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  actionText: { fontSize: 12, fontWeight: '700' },
});
