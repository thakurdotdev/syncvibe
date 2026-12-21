import { blurredArt } from '@/lib/artwork';
import { CustomSlider } from '@/components/music/MusicCards';
import { Gloss } from '@/components/ui/Finish';
import PressableScale from '@/components/ui/PressableScale';
import { useGroupMusic } from '@/context/GroupMusicContext';
import { useTheme } from '@/context/ThemeContext';
import { BUTTON_PRESS_SCALE, EASE_OUT } from '@/lib/motion';
import { useGroupPlaybackStore } from '@/stores/groupMusic/groupPlaybackStore';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { fonts } from '@/theme/typography';
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, useEffect } from 'react';
import { useIsFocused } from 'expo-router';
import { useAppActive } from '@/hooks/useAppActive';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeIn,
  LayoutAnimationConfig,
  ReduceMotion,
  cubicBezier,
  useReducedMotion,
} from 'react-native-reanimated';
import { ART_SWAP, CachedImage } from '@/components/ui/CachedImage';
import { useRoomControl } from './useRoomControl';

const PLAYBACK_FADE = {
  transitionProperty: 'opacity',
  transitionDuration: 120,
  transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
} as const;
const STATE_ENTER = FadeIn.duration(140)
  .easing(EASE_OUT)
  .withInitialValues({ opacity: 0.35 })
  .reduceMotion(ReduceMotion.System);

function PlaybackIcon({
  playing,
  loading,
  color,
  reduceMotion,
}: {
  playing: boolean;
  loading: boolean;
  color: string;
  reduceMotion: boolean;
}) {
  const transition = reduceMotion ? undefined : PLAYBACK_FADE;

  return (
    <View style={styles.playbackIcon} pointerEvents='none' importantForAccessibility='no'>
      <Animated.View style={[styles.glyph, transition, { opacity: !loading && !playing ? 1 : 0 }]}>
        <Ionicons name='play' size={20} color={color} style={styles.playGlyph} />
      </Animated.View>
      <Animated.View style={[styles.glyph, transition, { opacity: !loading && playing ? 1 : 0 }]}>
        <Ionicons name='pause' size={20} color={color} />
      </Animated.View>
      {loading && <ActivityIndicator size='small' color={color} />}
    </View>
  );
}

/** Progress subscribes to time on its own, so the card around it doesn't re-render per tick. */
const Progress = memo(function Progress({
  onSeek,
  locked,
}: {
  onSeek: (v: number) => void;
  locked: boolean;
}) {
  const { colors } = useTheme();
  const focused = useIsFocused();
  const active = useAppActive();
  const playing = useGroupPlaybackStore((s) => s.isPlaying);
  useEffect(() => {
    if (!focused || !active || !playing) return;
    const { startProgressPolling, stopProgressPolling } = useGroupPlaybackStore.getState();
    startProgressPolling();
    return stopProgressPolling;
  }, [focused, active, playing]);

  const currentTime = useGroupPlaybackStore((s) => s.currentTime);
  const duration = useGroupPlaybackStore((s) => s.duration);
  const formatTime = useGroupPlaybackStore((s) => s.formatTime);

  return (
    <View>
      {/* Keeps the slider's full touch height while taking little room in the layout. */}
      <View style={styles.slider} pointerEvents={locked ? 'none' : 'auto'}>
        <CustomSlider
          value={currentTime}
          maxValue={duration || 1}
          onSeek={onSeek}
          trackColor={colors.primary}
          inactiveTrackColor={`${colors.mutedForeground}33`}
          thumbSize={12}
          trackHeight={3}
        />
      </View>
      <View style={styles.times}>
        <Text style={[styles.time, { color: colors.mutedForeground }]}>
          {formatTime(currentTime)}
        </Text>
        <Text style={[styles.time, { color: colors.mutedForeground }]}>{formatTime(duration)}</Text>
      </View>
    </View>
  );
});

/**
 * Shared player for the room. One row says what's playing and holds the controls, so the title
 * gets the width; progress runs the full card below. The artwork also tints
 * the card, so every song gives the room its own colour.
 */
export const RoomPlayer = memo(function RoomPlayer({ onChooseSong }: { onChooseSong: () => void }) {
  const { colors, theme } = useTheme();
  const reduceMotion = useReducedMotion();
  const { handlePlayPause, handleSeek, skipSong, voteSkip } = useGroupMusic();
  const { canControl, skipVote } = useRoomControl();

  const song = useGroupPlaybackStore((s) => s.currentSong);
  const isPlaying = useGroupPlaybackStore((s) => s.isPlaying);
  const isLoading = useGroupPlaybackStore((s) => s.isLoading);
  const addedBy = useGroupSessionStore((s) => {
    const item = s.currentQueueIndex >= 0 ? s.queue[s.currentQueueIndex] : null;
    return item && !item.addedBy?.isSystem ? item.addedBy?.userName : null;
  });

  const isDark = theme === 'dark';

  if (!song) {
    return (
      <PressableScale
        onPress={onChooseSong}
        accessibilityRole='button'
        style={[styles.empty, { borderColor: colors.hairline }]}
      >
        <Gloss tone='surface' />
        <View style={[styles.emptyIcon, { backgroundColor: colors.raised }]}>
          <Ionicons name='musical-notes' size={20} color={colors.foreground} />
        </View>
        <View style={styles.meta}>
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Nothing playing yet</Text>
          <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
            Pick the first song for everyone.
          </Text>
        </View>
        <View style={[styles.emptyAdd, { backgroundColor: colors.primary }]}>
          <Gloss />
          <Ionicons name='add' size={20} color={colors.primaryForeground} />
        </View>
      </PressableScale>
    );
  }

  const art = song.image?.[2]?.link || song.image?.[1]?.link;
  const artTransition = reduceMotion ? undefined : ART_SWAP;
  const artist = song.artist_map?.primary_artists?.[0]?.name || song.subtitle || 'Unknown artist';

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
      {art ? (
        <CachedImage {...blurredArt(art, 45)} transition={artTransition} style={styles.tint} />
      ) : null}
      <View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: isDark ? 'rgba(10,10,11,0.74)' : 'rgba(255,255,255,0.82)' },
        ]}
      />

      <View style={styles.body}>
        <View style={styles.top}>
          <CachedImage
            source={{ uri: art }}
            transition={artTransition}
            style={[styles.art, { backgroundColor: colors.raised }]}
          />
          <LayoutAnimationConfig skipEntering>
            <Animated.View key={song.id} entering={STATE_ENTER} style={styles.meta}>
              <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>
                {song.name}
              </Text>
              <Text style={[styles.artist, { color: colors.mutedForeground }]} numberOfLines={1}>
                {artist}
              </Text>
              {!canControl ? (
                <View style={styles.note}>
                  <Ionicons name='lock-closed' size={10} color={colors.mutedForeground} />
                  <Text style={[styles.noteText, { color: colors.mutedForeground }]}>
                    Hosts control playback
                  </Text>
                </View>
              ) : addedBy ? (
                <Text
                  style={[styles.noteText, { color: colors.mutedForeground }]}
                  numberOfLines={1}
                >
                  Added by <Text style={{ color: colors.foreground }}>{addedBy}</Text>
                </Text>
              ) : null}
            </Animated.View>
          </LayoutAnimationConfig>
          <PressableScale
            onPress={() => handlePlayPause()}
            disabled={!canControl}
            scaleTo={BUTTON_PRESS_SCALE}
            accessibilityRole='button'
            accessibilityState={{ disabled: !canControl }}
            accessibilityLabel={isPlaying ? 'Pause for everyone' : 'Play for everyone'}
            style={[styles.play, { backgroundColor: colors.primary }, !canControl && styles.locked]}
          >
            <Gloss />
            <PlaybackIcon
              playing={isPlaying}
              loading={isLoading}
              color={colors.primaryForeground}
              reduceMotion={reduceMotion}
            />
          </PressableScale>
          {/* Without control, skipping becomes a vote the room settles. */}
          <PressableScale
            onPress={canControl ? skipSong : voteSkip}
            scaleTo={BUTTON_PRESS_SCALE}
            hitSlop={6}
            accessibilityRole='button'
            accessibilityState={{ selected: !canControl && skipVote.voted }}
            accessibilityLabel={
              canControl
                ? 'Skip to next song'
                : skipVote.voted
                  ? 'Take back your vote to skip'
                  : skipVote.count > 0 && skipVote.needed
                    ? `Vote to skip, ${skipVote.count} of ${skipVote.needed}`
                    : 'Vote to skip'
            }
            style={[
              styles.skip,
              !canControl && skipVote.voted && { backgroundColor: colors.raised },
            ]}
          >
            <Ionicons
              name='play-skip-forward'
              size={19}
              color={!canControl && !skipVote.voted ? colors.mutedForeground : colors.foreground}
            />
            {!canControl && skipVote.count > 0 ? (
              <Animated.View
                entering={STATE_ENTER}
                style={[styles.voteBadge, { backgroundColor: colors.foreground }]}
              >
                <Text style={[styles.voteText, { color: colors.background }]}>
                  {skipVote.count}
                  {skipVote.needed ? `/${skipVote.needed}` : ''}
                </Text>
              </Animated.View>
            ) : null}
          </PressableScale>
        </View>

        <Progress onSeek={handleSeek} locked={!canControl} />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  tint: { ...StyleSheet.absoluteFill, width: '100%', height: '100%', transform: [{ scale: 1.4 }] },
  body: { padding: 12, gap: 6 },
  // Above the slider, whose touch area reaches up behind this row.
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, zIndex: 1 },
  art: { width: 50, height: 50, borderRadius: 13 },
  meta: { flex: 1, minWidth: 0 },
  title: { fontFamily: fonts.displaySemibold, fontSize: 16.5, letterSpacing: -0.3 },
  artist: { fontSize: 13, marginTop: 1 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  noteText: { fontSize: 11.5, fontWeight: '500', marginTop: 3 },
  play: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  playbackIcon: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  glyph: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  playGlyph: { marginLeft: 2 },
  skip: {
    width: 36,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voteBadge: {
    position: 'absolute',
    top: 2,
    right: -4,
    minWidth: 18,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voteText: { fontSize: 9.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  locked: { opacity: 0.4 },
  slider: { marginVertical: -11 },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { fontSize: 10.5, fontVariant: ['tabular-nums'] },
  empty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontFamily: fonts.displaySemibold, fontSize: 16 },
  emptyText: { fontSize: 13, marginTop: 2 },
  emptyAdd: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
