import { mosaicOf } from '@/components/music/detail/format';
import { SaveAsPlaylistSheet } from '@/components/music/detail/SaveAsPlaylist';
import { TrackRow } from '@/components/music/detail/TrackRow';
import { useCollection } from '@/components/music/detail/useCollection';
import { PlayingBars } from '@/components/music/PlayingBars';
import { ART_SWAP, CachedImage } from '@/components/ui/CachedImage';
import { Gloss } from '@/components/ui/Finish';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { blurredArt } from '@/lib/artwork';
import { alpha } from '@/lib/color';
import { BUTTON_PRESS_SCALE, EASE_OUT, PRESS_SCALE, SPRING_PRESS } from '@/lib/motion';
import type { Station } from '@/lib/stations';
import { stationQuery, useStationSongs } from '@/queries/useMusic';
import { fonts, typography } from '@/theme/typography';
import type { Song } from '@/types/song';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeInLeft,
  FadeInRight,
  FadeOut,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { PlayIcon, SIDE } from './HomeFeed';

/** A preview nobody touches goes back to the card it replaced. */
const PREVIEW_IDLE_MS = 30_000;
/** Songs shown when the card opens its list, before "Show all". */
const PEEK = 5;
/** How far, or how fast, a swipe has to go to move to the next station. */
const SWIPE_COMMIT = 56;
const SWIPE_FLICK = 500;
/** Past the first or last station the card only gives a little. */
const EDGE_GIVE = 0.2;
const FOLLOW = 0.55;
/** More than this and the dots would be a ruler, not a hint. */
const MAX_DOTS = 20;
const HERO_RADIUS = 26;

const system = ReduceMotion.System;
const slideIn = (dir: number, delay = 0) =>
  (dir < 0 ? FadeInLeft : FadeInRight)
    .duration(220)
    .delay(delay)
    .easing(EASE_OUT)
    .reduceMotion(system);
const FADE_IN = FadeIn.duration(160).reduceMotion(system);
const FADE_OUT = FadeOut.duration(120).reduceMotion(system);
const POP_IN = ZoomIn.duration(200).easing(EASE_OUT).reduceMotion(system);
const PULSE = {
  animationName: { from: { opacity: 1 }, to: { opacity: 0.5 } },
  animationDuration: '800ms',
  animationDirection: 'alternate',
  animationIterationCount: 'infinite',
  animationTimingFunction: 'ease-in-out',
} as const;
const CHEVRON_TURN = {
  transitionProperty: 'transform',
  transitionDuration: 220,
  transitionTimingFunction: 'ease-out',
} as const;
const DOT_GROW = {
  transitionProperty: ['width', 'opacity'] as ('width' | 'opacity')[],
  transitionDuration: 200,
  transitionTimingFunction: 'ease-out' as const,
};

const FAN = [
  undefined,
  { transform: [{ translateY: 6 }, { rotate: '4deg' }] },
  { transform: [{ translateY: 12 }, { rotate: '8deg' }] },
];

/** What the card shows when nothing is being previewed: the mix for this time of day. */
export type RightNowDefault = { key: string; title: string; subtitle?: string; songs: Song[] };

const subtitleOf = (station: Station, signedIn: boolean) => {
  if (station.key === 'for-you') {
    return signedIn ? 'New for you, and songs you keep coming back to' : 'Popular right now';
  }
  if (station.source?.kind === 'mood') {
    return `From ${station.title.toLowerCase()} playlists, picked for your taste`;
  }
  return 'Featured right now';
};

// ─── Chips ──────────────────────────────────────────────────────────────────────────────────────

/**
 * One station. A tap shows it in the card rather than playing it; its songs start loading as
 * the finger lands. Filled while it plays, ringed while the card shows it.
 */
const StationChip = memo(function StationChip({
  station,
  shown,
  onPress,
  onLayoutX,
}: {
  station: Station;
  shown: boolean;
  onPress: (key: string) => void;
  onLayoutX: (key: string, x: number) => void;
}) {
  const { colors } = useTheme();
  const client = useQueryClient();
  const source = station.source ?? { kind: 'playlist' as const, id: '' };
  // Only reads what's already cached, to know whether this station is the one playing.
  const { data: fetched } = useQuery({ ...stationQuery(source), enabled: false });
  const { active } = useCollection(station.songs ?? fetched ?? EMPTY);

  const prefetch = useCallback(() => {
    if (station.source) client.prefetchQuery(stationQuery(station.source)).catch(() => {});
  }, [client, station.source]);

  return (
    <PressableScale
      onPress={() => onPress(station.key)}
      onPressIn={prefetch}
      onLayout={(e) => onLayoutX(station.key, e.nativeEvent.layout.x)}
      scaleTo={BUTTON_PRESS_SCALE}
      accessibilityRole='button'
      accessibilityState={{ selected: shown }}
      accessibilityLabel={station.title}
      accessibilityHint={shown ? 'Shows Right now again' : 'Shows it in the card above'}
      style={[
        styles.chip,
        {
          backgroundColor: active ? colors.foreground : colors.raised,
          borderColor: shown && !active ? colors.foreground : 'transparent',
        },
      ]}
    >
      {active ? <PlayingBars color={colors.background} active={false} /> : null}
      <Text
        style={[
          styles.chipText,
          {
            color: active ? colors.background : shown ? colors.foreground : colors.mutedForeground,
          },
        ]}
        numberOfLines={1}
      >
        {station.title}
      </Text>
    </PressableScale>
  );
});

const EMPTY: Song[] = [];

// ─── Card parts ─────────────────────────────────────────────────────────────────────────────────

const CardAction = memo(function CardAction({
  icon,
  label,
  onPress,
  on = false,
  trailing,
  accessibilityLabel,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  on?: boolean;
  trailing?: React.ReactNode;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={BUTTON_PRESS_SCALE}
      accessibilityRole='button'
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={trailing ? { expanded: on } : undefined}
      style={[
        styles.action,
        {
          borderColor: colors.hairline,
          backgroundColor: on ? colors.foreground : alpha(colors.foreground, 0.06),
        },
      ]}
    >
      <Ionicons name={icon} size={15} color={on ? colors.background : colors.foreground} />
      <Text style={[styles.actionText, { color: on ? colors.background : colors.foreground }]}>
        {label}
      </Text>
      {trailing}
    </PressableScale>
  );
});

const Dots = memo(function Dots({ count, at }: { count: number; at: number }) {
  const { colors } = useTheme();
  if (count < 2 || count > MAX_DOTS) return null;
  return (
    <View style={styles.dots} accessibilityElementsHidden importantForAccessibility='no'>
      {Array.from({ length: count }, (_, i) => (
        <Animated.View
          key={i}
          style={[
            styles.dot,
            DOT_GROW,
            {
              width: i === at ? 16 : 5,
              opacity: i === at ? 1 : 0.35,
              backgroundColor: i === at ? colors.foreground : colors.mutedForeground,
            },
          ]}
        />
      ))}
    </View>
  );
});

// ─── Right now ──────────────────────────────────────────────────────────────────────────────────

/**
 * The stations as chips and the one card to play from. Tapping a chip, or swiping the card,
 * previews that station in the card without playing it; Play starts it. "Right now", a second
 * tap on the chip, half a minute untouched or leaving Home puts the mix for this time of day
 * back. The card also opens its songs, shuffles them and saves them as a playlist.
 */
export const RightNow = memo(function RightNow({
  stations,
  fallback,
}: {
  stations: Station[];
  fallback: RightNowDefault;
}) {
  const { colors } = useTheme();
  const { user } = useUser();
  const signedIn = Boolean(user?.userid);

  // null: the card's own mix. Otherwise the station being previewed.
  const [picked, setPicked] = useState<string | null>(null);
  const [dir, setDir] = useState(1);
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(0);

  const station =
    picked && picked !== fallback.key ? stations.find((s) => s.key === picked) : undefined;
  const shownKey = station?.key ?? fallback.key;
  const pages = useMemo(
    () => [fallback.key, ...stations.map((s) => s.key).filter((k) => k !== fallback.key)],
    [fallback.key, stations]
  );
  const at = pages.indexOf(shownKey);

  const fetched = useStationSongs(station);
  const songs = station ? fetched.songs : fallback.songs;
  const loading = Boolean(station) && fetched.isLoading;
  const failed = Boolean(station) && fetched.isError && !songs.length;
  const collection = useCollection(songs);
  const { active, playing, toggle, shuffle, playAt } = collection;

  const title = station?.title ?? fallback.title;
  const subtitle = failed
    ? "Couldn't load these songs. Tap to try again."
    : station
      ? subtitleOf(station, signedIn)
      : fallback.subtitle;
  const kicker = !station
    ? 'RIGHT NOW'
    : active
      ? 'PLAYING'
      : station.source?.kind === 'mood'
        ? 'PREVIEW · MOOD'
        : 'PREVIEW';

  const show = useCallback(
    (key: string) => {
      const next = key === fallback.key ? null : key;
      setTouched((n) => n + 1);
      if (next === picked) return;
      setDir(Math.sign(pages.indexOf(key) - pages.indexOf(shownKey)) || 1);
      setPicked(next);
      setOpen(false);
      setShowAll(false);
    },
    [fallback.key, picked, pages, shownKey]
  );
  const restore = useCallback(() => show(fallback.key), [show, fallback.key]);

  // A second tap on the chip being shown puts the card back.
  const onChip = useCallback(
    (key: string) => (key === shownKey ? restore() : show(key)),
    [shownKey, restore, show]
  );

  // Swiping moves the chips along too, so the one shown is in view.
  const chipRow = useRef<ScrollView>(null);
  const chipX = useRef(new Map<string, number>());
  const onChipLayout = useCallback((key: string, x: number) => chipX.current.set(key, x), []);
  // The chip a swipe moved to, brought into view; a tapped chip is already in view.
  const [swipedTo, setSwipedTo] = useState<{ key: string } | null>(null);
  const step = useCallback(
    (delta: number) => {
      const next = pages[at + delta];
      if (!next) return;
      show(next);
      setSwipedTo({ key: next });
    },
    [pages, at, show]
  );
  useEffect(() => {
    const chip = swipedTo && chipX.current.get(swipedTo.key);
    if (chip != null) chipRow.current?.scrollTo({ x: Math.max(0, chip - SIDE - 40) });
  }, [swipedTo]);

  // Untouched for a while, and not playing it: the preview gives way to Right now again.
  useEffect(() => {
    if (!picked || active) return undefined;
    const timer = setTimeout(() => {
      setDir(-1);
      setPicked(null);
      setOpen(false);
    }, PREVIEW_IDLE_MS);
    return () => clearTimeout(timer);
  }, [picked, active, touched]);

  // Coming back to Home finds Right now, not whatever was being looked at before.
  useFocusEffect(
    useCallback(
      () => () => {
        setPicked(null);
        setOpen(false);
        setShowAll(false);
      },
      []
    )
  );

  // The card follows a sideways swipe; up and down still scroll the page.
  const x = useSharedValue(0);
  // 1 from a swipe's start until a moment after it ends: the lift isn't a tap on the card.
  const swiping = useSharedValue(0);
  const first = at <= 0;
  const last = at >= pages.length - 1;
  const swipe = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-10, 10])
    .onStart(() => {
      swiping.set(1);
    })
    .onUpdate((e) => {
      const edge = (e.translationX > 0 && first) || (e.translationX < 0 && last);
      x.set(e.translationX * (edge ? EDGE_GIVE : FOLLOW));
    })
    .onEnd((e, success) => {
      if (!success) return;
      if (e.translationX < -SWIPE_COMMIT || e.velocityX < -SWIPE_FLICK) scheduleOnRN(step, 1);
      else if (e.translationX > SWIPE_COMMIT || e.velocityX > SWIPE_FLICK) scheduleOnRN(step, -1);
    })
    .onFinalize(() => {
      x.set(withSpring(0, SPRING_PRESS));
      swiping.set(withDelay(300, withTiming(0, { duration: 0 })));
    });
  const followStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));

  const covers = mosaicOf(songs).slice(0, 3);
  // While a station loads, the last cover stays behind the card rather than going blank.
  const [backdrop, setBackdrop] = useState(covers[0]);
  if (covers[0] && covers[0] !== backdrop) setBackdrop(covers[0]);

  const onCardPress = useCallback(() => {
    if (swiping.get() > 0) return;
    setTouched((n) => n + 1);
    if (failed) void fetched.refetch();
    else toggle();
  }, [failed, fetched, toggle, swiping]);

  if (!fallback.songs.length && !stations.length) return null;

  const visibleSongs = showAll ? songs : songs.slice(0, PEEK);
  const ready = !loading && songs.length > 0;

  return (
    <View>
      {stations.length ? (
        <ScrollView
          ref={chipRow}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
          style={styles.chipRow}
        >
          {stations.map((s) => (
            <StationChip
              key={s.key}
              station={s}
              shown={s.key === shownKey}
              onPress={onChip}
              onLayoutX={onChipLayout}
            />
          ))}
        </ScrollView>
      ) : null}

      <GestureDetector gesture={swipe}>
        <Animated.View entering={FADE_IN} style={styles.heroWrap}>
          <PressableScale
            onPress={onCardPress}
            disabled={loading || (!songs.length && !failed)}
            scaleTo={PRESS_SCALE}
            accessibilityRole='button'
            accessibilityLabel={`${playing ? 'Pause' : 'Play'} ${title}`}
            accessibilityHint='Swipe left or right for other stations'
            style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.hairline }]}
          >
            {backdrop ? (
              <CachedImage
                {...blurredArt(backdrop, 50)}
                transition={ART_SWAP}
                style={[StyleSheet.absoluteFill, styles.heroArt]}
              />
            ) : null}
            <View
              pointerEvents='none'
              style={[
                StyleSheet.absoluteFill,
                styles.heroRound,
                { backgroundColor: `${colors.card}B3` },
              ]}
            />
            <View
              pointerEvents='none'
              style={[styles.heroSheen, { backgroundColor: colors.sheen }]}
            />

            <Animated.View style={followStyle}>
              <View style={styles.kickRow}>
                <Animated.Text
                  key={kicker}
                  entering={FADE_IN}
                  style={[styles.kicker, { color: colors.mutedForeground }]}
                >
                  {kicker}
                </Animated.Text>
                {picked ? (
                  <Animated.View entering={POP_IN} exiting={FADE_OUT}>
                    <PressableScale
                      onPress={restore}
                      scaleTo={BUTTON_PRESS_SCALE}
                      hitSlop={8}
                      accessibilityRole='button'
                      accessibilityLabel='Back to Right now'
                      style={[styles.restore, { backgroundColor: alpha(colors.foreground, 0.1) }]}
                    >
                      <Ionicons name='arrow-undo' size={12} color={colors.foreground} />
                      <Text style={[styles.restoreText, { color: colors.foreground }]}>
                        Right now
                      </Text>
                    </PressableScale>
                  </Animated.View>
                ) : null}
              </View>

              <Animated.View key={`words-${shownKey}`} entering={slideIn(dir)}>
                <Text style={[styles.heroTitle, { color: colors.foreground }]} numberOfLines={2}>
                  {title}
                </Text>
                {subtitle ? (
                  <Text
                    style={[styles.heroSub, { color: colors.mutedForeground }]}
                    numberOfLines={2}
                  >
                    {subtitle}
                  </Text>
                ) : null}
              </Animated.View>

              <View style={styles.heroBottom}>
                <View style={styles.fan}>
                  {loading
                    ? [0, 1, 2].map((i) => (
                        <View key={i} style={[styles.fanSlot, { zIndex: 3 - i }]}>
                          <Animated.View
                            style={[
                              styles.fanCover,
                              PULSE,
                              { borderColor: colors.card, backgroundColor: colors.raised },
                              FAN[i],
                            ]}
                          />
                        </View>
                      ))
                    : covers.map((uri, i) => (
                        <Animated.View
                          key={`${shownKey}-${uri}`}
                          entering={slideIn(dir, 30 + i * 30)}
                          style={[styles.fanSlot, { zIndex: 3 - i }]}
                        >
                          <CachedImage
                            source={{ uri }}
                            style={[
                              styles.fanCover,
                              { borderColor: colors.card, backgroundColor: colors.raised },
                              FAN[i],
                            ]}
                          />
                        </Animated.View>
                      ))}
                </View>
                <View
                  style={[
                    styles.heroPlay,
                    { backgroundColor: colors.primary },
                    !ready && styles.dimmed,
                  ]}
                >
                  <Gloss />
                  <PlayIcon playing={playing} size={22} color={colors.primaryForeground} />
                </View>
              </View>

              {ready ? (
                <View style={styles.actions}>
                  <CardAction
                    icon='list'
                    label='Songs'
                    on={open}
                    accessibilityLabel={open ? 'Hide songs' : 'Show songs'}
                    onPress={() => {
                      setTouched((n) => n + 1);
                      setOpen((v) => !v);
                      setShowAll(false);
                    }}
                    trailing={
                      <Animated.View
                        style={[
                          CHEVRON_TURN,
                          { transform: [{ rotate: open ? '180deg' : '0deg' }] },
                        ]}
                      >
                        <Ionicons
                          name='chevron-down'
                          size={14}
                          color={open ? colors.background : colors.mutedForeground}
                        />
                      </Animated.View>
                    }
                  />
                  {songs.length > 1 ? (
                    <CardAction icon='shuffle' label='Shuffle' onPress={shuffle} />
                  ) : null}
                  {signedIn ? (
                    <CardAction
                      icon='add'
                      label='Save'
                      accessibilityLabel='Save as a playlist'
                      onPress={() => setSaving(true)}
                    />
                  ) : null}
                </View>
              ) : null}
            </Animated.View>

            {open && ready ? (
              <View style={styles.peek}>
                {visibleSongs.map((song, i) => (
                  <Animated.View
                    key={song.id}
                    entering={FadeIn.duration(180)
                      .delay(Math.min(i, 8) * 25)
                      .reduceMotion(system)}
                  >
                    <TrackRow song={song} index={i} onPlay={playAt} />
                  </Animated.View>
                ))}
                {songs.length > PEEK ? (
                  <PressableScale
                    onPress={() => setShowAll((v) => !v)}
                    scaleTo={BUTTON_PRESS_SCALE}
                    accessibilityRole='button'
                    style={styles.showAll}
                  >
                    <Text style={[styles.showAllText, { color: colors.mutedForeground }]}>
                      {showAll ? 'Show fewer' : `Show all ${songs.length}`}
                    </Text>
                  </PressableScale>
                ) : null}
              </View>
            ) : null}

            <Dots count={pages.length} at={at} />
          </PressableScale>
        </Animated.View>
      </GestureDetector>

      <SaveAsPlaylistSheet
        open={saving}
        onClose={() => setSaving(false)}
        songs={songs}
        name={title}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  chipRow: { flexGrow: 0 },
  chips: { flexDirection: 'row', gap: 6, paddingHorizontal: SIDE, paddingTop: 14 },
  chip: {
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 17,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  chipText: { ...typography.labelMd, fontSize: 13.5 },

  heroWrap: { marginHorizontal: SIDE, marginTop: 18 },
  hero: {
    borderRadius: HERO_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
    paddingBottom: 14,
    overflow: 'hidden',
  },
  heroArt: { opacity: 0.9, borderRadius: HERO_RADIUS },
  heroRound: { borderRadius: HERO_RADIUS },
  heroSheen: { position: 'absolute', top: 0, left: HERO_RADIUS, right: HERO_RADIUS, height: 1 },
  kickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 26,
  },
  kicker: { ...typography.labelSm, letterSpacing: 1.4 },
  restore: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 26,
    paddingLeft: 9,
    paddingRight: 11,
    borderRadius: 13,
  },
  restoreText: { ...typography.labelSm, fontSize: 12 },
  heroTitle: {
    fontFamily: fonts.displayHeavy,
    fontSize: 27,
    lineHeight: 30,
    letterSpacing: -0.8,
    marginTop: 2,
  },
  heroSub: { ...typography.bodySm, marginTop: 4 },
  heroBottom: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: 18,
    paddingBottom: 12,
  },
  fan: { flexDirection: 'row', height: 96 },
  fanSlot: { marginRight: -24 },
  fanCover: {
    width: 84,
    height: 84,
    borderRadius: 12,
    borderWidth: 2,
    // A system shadow, not a blurred one: this scrolls, and a blurred shadow is redrawn each frame.
    elevation: 4,
  },
  heroPlay: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  dimmed: { opacity: 0.5 },

  actions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionText: { ...typography.labelMd, fontSize: 13 },

  // TrackRow brings its own margin; the card's padding would double it.
  peek: { marginHorizontal: -18, marginTop: 10 },
  showAll: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 16 },
  showAllText: { ...typography.labelMd },

  dots: { flexDirection: 'row', justifyContent: 'center', gap: 5, marginTop: 14 },
  dot: { height: 5, borderRadius: 3 },
});
