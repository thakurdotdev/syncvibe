import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { EASE_OUT, IMAGE_FADE_MS, ROW_PRESS_SCALE } from '@/lib/motion';
import { fonts } from '@/theme/typography';
import { Song } from '@/types/song';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { artworkOverlay } from '@/theme/color';
import { alpha } from '@/lib/color';
import { memo, useEffect, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { CachedImage } from '@/components/ui/CachedImage';
import Animated, {
  useAnimatedReaction,
  withDelay,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
  FadeIn,
  FadeInLeft,
  FadeInRight,
  FadeOut,
  FadeOutLeft,
  FadeOutRight,
  ReduceMotion,
} from 'react-native-reanimated';
import { ArtworkCarousel } from './ArtworkCarousel';
import { LikeButton } from '../LikeButton';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';

import { RoomOwnsPlayback } from './RoomOwnsPlayback';
import { Scrubber, secondary, Transport } from './PlayerControls';
import { LyricsGlance, PlainLyricsLink } from '../lyrics/LyricsGlance';
import { LyricsSheet } from '../lyrics/LyricsSheet';
import { heardPosition, useLyricsPlayback } from '../lyrics/useLyricsPlayback';
import { prefetchLyrics, useLyrics } from '@/queries/useLyrics';
import { useLyricsPrefs } from '@/stores/lyricsPrefsStore';
import { useQueryClient } from '@tanstack/react-query';

// The title moves with the artwork: the old one leaves the way the cover went and the new one
// follows it in. Exits are quicker than entries, so the two barely overlap.
const system = ReduceMotion.System;
const TEXT_ENTER_MS = 220;
const TEXT_EXIT_MS = 120;
const TEXT_MOTION = {
  next: {
    entering: FadeInRight.duration(TEXT_ENTER_MS).easing(EASE_OUT).reduceMotion(system),
    exiting: FadeOutLeft.duration(TEXT_EXIT_MS).easing(EASE_OUT).reduceMotion(system),
  },
  prev: {
    entering: FadeInLeft.duration(TEXT_ENTER_MS).easing(EASE_OUT).reduceMotion(system),
    exiting: FadeOutRight.duration(TEXT_EXIT_MS).easing(EASE_OUT).reduceMotion(system),
  },
} as const;
const UP_NEXT_ENTER = FadeIn.duration(180).easing(EASE_OUT).reduceMotion(system);
const UP_NEXT_EXIT = FadeOut.duration(100).easing(EASE_OUT).reduceMotion(system);
const lyricShade = [
  alpha(artworkOverlay.shade, 0),
  alpha(artworkOverlay.shade, 0.7),
  alpha(artworkOverlay.shade, 0.84),
] as const;

interface PlayerTabProps {
  currentSong: Song;
  artistName: string;
  artworkSize: number;
  screenWidth: number;
  queueIndex: number;
  prevSong: Song | null;
  nextSong: Song | null;
  queueCount: number;
  bottomInset: number;
  isOpen: boolean;
  onOpenQueue: () => void;
  /** 0 in the deck, 1 full screen. The cover hides until it's full: a copy flies in instead. */
  morph: SharedValue<number>;
  /** Where the cover sits, from the top of this tab: the flying copy lands there. */
  onArtLayout: (top: number) => void;
}

/** Now playing: artwork, song, position, transport, and the way into the queue. */
export const PlayerTab = memo(function PlayerTab({
  currentSong,
  artistName,
  artworkSize,
  screenWidth,
  queueIndex,
  prevSong,
  nextSong,
  queueCount,
  bottomInset,
  isOpen,
  onOpenQueue,
  morph,
  onArtLayout,
}: PlayerTabProps) {
  const { colors } = useTheme();
  const quiet = secondary(colors.foreground);
  const nextArt = nextSong?.image?.[1]?.link || nextSong?.image?.[0]?.link;
  const inRoom = useGroupSessionStore((s) => Boolean(s.currentGroup));
  // Two lines of the lyrics on the cover; tapping them opens the whole song.
  const lyrics = useLyricsPlayback();
  const showLyrics = useLyricsPrefs((s) => s.showLyrics);

  const [lyricsOpen, setLyricsOpen] = useState(false);
  const client = useQueryClient();
  const { data: lyricsData } = useLyrics(lyrics.songId, showLyrics);
  const glance =
    showLyrics && (lyricsData?.kind === 'synced' || lyricsData?.kind === 'plain')
      ? lyricsData
      : null;
  useEffect(() => {
    if (isOpen && showLyrics) prefetchLyrics(client, lyrics.nextSongId);
  }, [client, isOpen, lyrics.nextSongId, showLyrics]);

  // The orb and carousel swap at 1. Never change the landing box when lyrics arrive.
  const opacity = useSharedValue(0);
  const visibleSong = glance && isOpen ? lyrics.songId : null;
  useAnimatedReaction(
    () => (morph.get() >= 1 ? visibleSong : null),
    (song, previous) => {
      if (song === previous) return;
      opacity.set(0);
      if (song)
        opacity.set(
          withDelay(
            160,
            withTiming(1, { duration: 280, easing: EASE_OUT, reduceMotion: system }),
            system
          )
        );
    }
  );
  const glanceStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  // Which way the last song change went, set while rendering so the new title animates the right
  // way on its first frame. Only one step back is "previous": jumps, and wrapping round to the
  // start, read as moving on. A reorder moves the index without changing the song: no change.
  const [shown, setShown] = useState({ id: currentSong.id, index: queueIndex });
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  if (shown.id !== currentSong.id || shown.index !== queueIndex) {
    if (shown.id !== currentSong.id) setDirection(queueIndex === shown.index - 1 ? 'prev' : 'next');
    setShown({ id: currentSong.id, index: queueIndex });
  }
  const textMotion = TEXT_MOTION[direction];

  const coverStyle = useAnimatedStyle(() => ({ opacity: morph.get() >= 1 ? 1 : 0 }));
  const onArtAreaLayout = (e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout;
    if (height > 0) onArtLayout(y + (height - artworkSize) / 2);
  };

  return (
    <View style={[styles.root, { paddingBottom: Math.max(14, bottomInset + 6) }]}>
      <Animated.View style={[styles.artArea, coverStyle]} onLayout={onArtAreaLayout}>
        <ArtworkCarousel
          song={currentSong}
          prev={prevSong}
          next={nextSong}
          index={queueIndex}
          size={artworkSize}
          width={screenWidth}
        >
          {glance && (
            <Animated.View style={[styles.glance, glanceStyle]} pointerEvents='box-none'>
              <LinearGradient
                pointerEvents='none'
                colors={lyricShade}
                locations={[0, 0.35, 1]}
                style={StyleSheet.absoluteFill}
              />
              {glance?.kind === 'synced' ? (
                <LyricsGlance
                  lines={glance.lines}
                  getPosition={heardPosition}
                  active={isOpen}
                  onOpen={() => setLyricsOpen(true)}
                />
              ) : glance?.kind === 'plain' ? (
                <PlainLyricsLink onArtwork lyrics={glance} onOpen={() => setLyricsOpen(true)} />
              ) : null}
            </Animated.View>
          )}
        </ArtworkCarousel>
      </Animated.View>
      <LyricsSheet
        hasHinglish={Boolean(glance?.hinglish?.length)}
        isVisible={lyricsOpen}
        onClose={() => setLyricsOpen(false)}
        songId={lyrics.songId}
        nextSongId={lyrics.nextSongId}
        songName={currentSong.name}
        onSeek={lyrics.onSeek}
      />

      <View style={styles.panel}>
        <View style={styles.titleRow}>
          <Animated.View
            key={currentSong.id}
            entering={textMotion.entering}
            exiting={textMotion.exiting}
            style={styles.titleText}
          >
            <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>
              {currentSong.name}
            </Text>
            <Text style={[styles.artist, { color: quiet }]} numberOfLines={1}>
              {artistName}
            </Text>
          </Animated.View>
          <LikeButton song={currentSong} />
        </View>

        {inRoom ? (
          <RoomOwnsPlayback />
        ) : (
          <>
            <Scrubber active={isOpen} fallbackDuration={Number(currentSong.duration) || 0} />
            <Transport />
          </>
        )}

        <PressableScale
          onPress={onOpenQueue}
          scaleTo={ROW_PRESS_SCALE}
          accessibilityRole='button'
          accessibilityLabel={nextSong ? `Open queue. Up next: ${nextSong.name}` : 'Open queue'}
          style={[styles.upNext, { backgroundColor: `${colors.foreground}0F` }]}
        >
          {/* Cross-fades when the next song changes, instead of blinking to it. */}
          <Animated.View
            key={nextSong?.id ?? 'none'}
            entering={UP_NEXT_ENTER}
            exiting={UP_NEXT_EXIT}
            style={styles.upNextSong}
          >
            {nextArt ? (
              <CachedImage
                source={{ uri: nextArt }}
                style={[styles.upNextArt, { backgroundColor: `${colors.foreground}14` }]}
                transition={IMAGE_FADE_MS}
              />
            ) : (
              <View style={[styles.upNextArt, styles.upNextEmpty]}>
                <Ionicons name='musical-notes' size={16} color={quiet} />
              </View>
            )}
            <View style={styles.upNextText}>
              <Text style={[styles.upNextLabel, { color: quiet }]}>
                {nextSong ? 'Up next' : 'Queue'}
              </Text>
              <Text style={[styles.upNextName, { color: colors.foreground }]} numberOfLines={1}>
                {nextSong ? nextSong.name : 'Nothing after this song'}
              </Text>
            </View>
          </Animated.View>
          {queueCount > 0 && (
            <Text style={[styles.upNextCount, { color: quiet }]}>{queueCount}</Text>
          )}
          {/* Points up: this row is also where the swipe up to the queue suggests itself. */}
          <Ionicons name='chevron-up' size={19} color={colors.foreground} />
        </PressableScale>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1 },
  artArea: { flex: 1, justifyContent: 'center' },
  glance: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingTop: 54,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    overflow: 'hidden',
  },
  panel: { paddingHorizontal: 20, gap: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleText: { flex: 1, minWidth: 0 },
  title: { fontFamily: fonts.display, fontSize: 27, lineHeight: 32, letterSpacing: -0.6 },
  artist: { fontSize: 15, fontWeight: '500', marginTop: 2 },
  upNext: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 60,
    paddingLeft: 8,
    paddingRight: 14,
    borderRadius: 18,
    marginTop: 2,
  },
  upNextSong: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  upNextArt: { width: 42, height: 42, borderRadius: 9 },
  upNextEmpty: { alignItems: 'center', justifyContent: 'center' },
  upNextText: { flex: 1, minWidth: 0 },
  upNextLabel: { fontSize: 11, fontWeight: '600' },
  upNextName: { fontSize: 15, fontWeight: '600', marginTop: 1 },
  upNextCount: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
