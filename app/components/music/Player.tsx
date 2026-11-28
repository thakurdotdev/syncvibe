import { blurredArt } from '@/lib/artwork';
import { project } from '@/lib/motion';
import { LANDED, openOrigin, orbOrigin, playerOpenness, type MorphOrigin } from '@/lib/playerMorph';
import { SWIPE_DIRECTION_DECIDED } from '@/lib/swipe';
import { useTheme } from '@/context/ThemeContext';
import {
  setFullPlayerOpen,
  setOnCloseFullPlayer,
  setOnOpenFullPlayer,
  useCurrentSong,
  useIsPlaying,
  useQueueCount,
  useQueueNeighbors,
} from '@/stores/playerStore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, StyleSheet, View, useWindowDimensions } from 'react-native';
import { CachedImage } from '@/components/ui/CachedImage';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  clamp,
  interpolate,
  useAnimatedReaction,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import NewPlayerDrawer from './NewPlayerDrawer';
import { PAUSED_SCALE } from './player/ArtworkCarousel';
import { PLAYER_HEADER_HEIGHT, PlayerHeader, TabType } from './player/PlayerHeader';
import { PlayerTab } from './player/PlayerTab';
import { QueueTab } from './player/QueueTab';

const DISMISS_DISTANCE = 110;
const DISMISS_VELOCITY = 500;
/** Share of the queue's travel a swipe must be heading past, on release, to open or close it. */
const QUEUE_COMMIT_DISTANCE = 0.15;
/** Shorter than this was a stray touch, however fast. */
const QUEUE_MIN_MOVE = 16;
/**
 * A pull on the queue list takes over after this much movement. Under Android's 8dp touch slop,
 * so it decides before the list starts to scroll or stretch.
 */
const PULL_SLOP = 6;
/** Height the header and the player's own rows need; the artwork takes whatever is left. */
const CHROME_HEIGHT = 350;
/** Space either side of the artwork. */
const ARTWORK_MARGIN = 16;
const MIN_ARTWORK = 180;

/** The cover's corners, as in ArtworkCarousel. */
const COVER_RADIUS = 18;
/** Corners the sheet takes on while you pull it down, so it already looks like it's leaving. */
const DRAG_RADIUS = 28;
/** The player's own content fades in over this part of the open, once there's room for it. */
const CONTENT_IN: [number, number] = [0.45, 0.92];

const lerp = (from: number, to: number, t: number) => {
  'worklet';
  return from + (to - from) * t;
};

const system = ReduceMotion.System;
// No overshoot: the sheet must never lift past the top and show the app behind it.
const BACKDROP_FADE = { duration: 260, effect: 'cross-dissolve' } as const;
const OPEN = { duration: 440, dampingRatio: 1, reduceMotion: system } as const;
const CLOSE = { duration: 380, dampingRatio: 1, reduceMotion: system } as const;
const SNAP_BACK = { duration: 260, dampingRatio: 1, reduceMotion: system } as const;
const QUEUE_SETTLE = { duration: 300, dampingRatio: 1, reduceMotion: system } as const;

/** The artwork, blurred and heavily scrimmed, tints the page without hurting legibility. */
const Backdrop = ({ uri }: { uri?: string }) => {
  const { colors, theme } = useTheme();
  // Secondary text is foreground at 70%: these scrims keep it AA on any artwork colour.
  const scrim = theme === 'dark' ? 'D6' : 'E0';
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents='none'>
      {uri ? (
        // The old backdrop stays until the next song's is ready, then dissolves into it.
        <CachedImage
          {...blurredArt(uri, 28)}
          transition={BACKDROP_FADE}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View
        style={[StyleSheet.absoluteFill, { backgroundColor: `${colors.background}${scrim}` }]}
      />
    </View>
  );
};

export default function Player() {
  const { colors } = useTheme();
  const currentSong = useCurrentSong();
  const queueCount = useQueueCount();
  const { index: queueIndex, prev: prevSong, next: nextSong } = useQueueNeighbors();
  const [activeTab, setActiveTab] = useState<TabType>('player');
  const [isOpen, setIsOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [playerDrawerOpen, setPlayerDrawerOpen] = useState(false);

  const isPlaying = useIsPlaying();
  /**
   * The player grows out of the deck and shrinks back into it: 0 is the shape it came from
   * (lib/playerMorph), 1 full screen. `dragY` is how far you've pulled it down while open.
   */
  const progress = playerOpenness;
  const dragY = useSharedValue(0);
  const startY = useSharedValue(0);
  /** The shape it's growing from or shrinking into this time. */
  const origin = useSharedValue<MorphOrigin | null>(null);
  /** Where the cover sits in the full player, measured from its layout (not the screen). */
  const coverTop = useSharedValue(-1);
  const coverScale = useSharedValue(1);
  // Set by the player tab: the cover shrinks to make room for the lyrics under it.
  const artScale = useSharedValue(1);
  /** Mounted and drawn from the first frame of opening until the last of closing. */
  const shown = useSharedValue(false);
  /**
   * Whether the cover's place in the player has been measured. Until it has, the closed player
   * stays laid out (invisible: at rest its opacity is 0), so the very first open already knows
   * where the cover lands instead of finding out mid-flight and veering.
   */
  const coverMeasured = useSharedValue(false);
  /**
   * Bumped when the player finishes closing, so its styles are applied again even if nothing
   * else changed. If the view and the values ever disagree (the player showing while the values
   * say it's closed), closing then puts the view right instead of being a no-op.
   */
  const redraw = useSharedValue(0);
  /** The player's own record of being open: what back and ✕ go by, never the animation. */
  const openRef = useRef(false);
  /** Each open or close gets a number, so a late timer from an earlier one does nothing. */
  const moveToken = useRef(0);
  const closeGuard = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Counts swipes that closed the player, so the JS side can guard those closes too. */
  const swipeClosed = useSharedValue(0);
  const queueShown = useSharedValue(0);
  const queueOpen = useSharedValue(false);
  const startQueueShown = useSharedValue(0);
  const draggingQueue = useSharedValue(false);
  /** Which way this swipe is going isn't known yet: see SWIPE_DIRECTION_DECIDED. */
  const directionPending = useSharedValue(false);
  /** The queue list's scroll offset, so a pull on the list knows whether it starts at the top. */
  const queueScrollY = useSharedValue(0);
  const listTouchX = useSharedValue(0);
  const listTouchY = useSharedValue(0);
  /** How far the queue slides: from just below the screen up to under the header. */
  const queueTravel = screenHeight - insets.top - PLAYER_HEADER_HEIGHT;

  useEffect(() => {
    coverScale.set(isPlaying ? 1 : PAUSED_SCALE);
  }, [coverScale, isPlaying]);

  const openPlayer = useCallback(() => {
    moveToken.current += 1;
    if (closeGuard.current) clearTimeout(closeGuard.current);
    openRef.current = true;
    setIsOpen(true);
    origin.set(openOrigin.get() ?? orbOrigin.get());
    dragY.set(0);
    shown.set(true);
    progress.set(withSpring(1, OPEN));
  }, [dragY, origin, progress, shown]);

  useEffect(() => {
    setOnOpenFullPlayer(openPlayer);
    return () => setOnOpenFullPlayer(null);
  }, [openPlayer]);

  useEffect(() => {
    setFullPlayerOpen(isOpen);
    if (isOpen) return;
    // Closed: back goes to the app again, and no close guard is left waiting.
    openRef.current = false;
    if (closeGuard.current) clearTimeout(closeGuard.current);
    closeGuard.current = null;
  }, [isOpen]);

  const handleClosed = useCallback(() => {
    shown.set(false);
    dragY.set(0);
    redraw.set(redraw.get() + 1);
    setIsOpen(false);
    setActiveTab('player');
    queueShown.set(0);
    queueOpen.set(false);
  }, [dragY, queueOpen, queueShown, redraw, shown]);

  const animateClosed = useCallback(
    (velocity = 0) => {
      'worklet';
      // Into the orb wherever it opened from: that's where the song lives while it's closed.
      origin.set(orbOrigin.get() ?? origin.get());
      // A flick down carries into the shrink: speed in points becomes speed in progress.
      progress.set(
        withSpring(0, { ...CLOSE, velocity: -velocity / screenHeight }, (finished) => {
          if (finished) scheduleOnRN(handleClosed);
        })
      );
    },
    [handleClosed, origin, progress, screenHeight]
  );

  const showTab = useCallback(
    (tab: TabType) => {
      setActiveTab(tab);
      queueOpen.set(tab === 'queue');
      queueShown.set(withSpring(tab === 'queue' ? 1 : 0, QUEUE_SETTLE));
    },
    [queueOpen, queueShown]
  );
  const openQueue = useCallback(() => showTab('queue'), [showTab]);

  /**
   * Closes the player from the JS side (✕, back, the queue's way out). The close normally
   * finishes when its animation does; if that animation is interrupted or was already at its
   * end (nothing to animate), it finishes anyway a moment later, so the player can't be left
   * on screen with nothing able to close it.
   */
  const guardClose = useCallback(() => {
    const token = ++moveToken.current;
    if (closeGuard.current) clearTimeout(closeGuard.current);
    closeGuard.current = setTimeout(() => {
      closeGuard.current = null;
      if (moveToken.current === token && openRef.current) handleClosed();
    }, CLOSE.duration + 600);
  }, [handleClosed]);

  useAnimatedReaction(
    () => swipeClosed.get(),
    (now, previous) => {
      if (previous !== null && now !== previous) scheduleOnRN(guardClose);
    },
    [guardClose]
  );

  const closePlayer = useCallback(() => {
    if (progress.get() <= 0.001) {
      moveToken.current += 1;
      handleClosed();
      return;
    }
    animateClosed();
    guardClose();
  }, [animateClosed, guardClose, handleClosed, progress]);

  useEffect(() => {
    // Coming back to the app, put the player's view in line with its values again.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') redraw.set(redraw.get() + 1);
    });
    return () => {
      sub.remove();
      if (closeGuard.current) clearTimeout(closeGuard.current);
    };
  }, [redraw]);

  useEffect(() => {
    setOnCloseFullPlayer(closePlayer);
    return () => setOnCloseFullPlayer(null);
  }, [closePlayer]);

  const handleBack = useCallback(() => {
    if (activeTab === 'queue') showTab('player');
    else closePlayer();
  }, [activeTab, closePlayer, showTab]);

  const artistName = useMemo(
    () =>
      currentSong?.artist_map?.artists
        ?.slice(0, 3)
        ?.map((artist) => artist.name)
        .join(', ') || '',
    [currentSong]
  );

  const artworkSize = useMemo(() => {
    const room = screenHeight - insets.top - insets.bottom - CHROME_HEIGHT;
    return Math.min(screenWidth - ARTWORK_MARGIN * 2, Math.max(MIN_ARTWORK, room));
  }, [screenWidth, screenHeight, insets.top, insets.bottom]);

  /**
   * The player's vertical swipe. On the song, up brings the queue and down closes the player;
   * on the queue, down goes back to the song. Both follow the finger until release.
   */
  const makeVerticalGesture = useCallback(
    () =>
      Gesture.Pan()
        .activeOffsetY([-10, 10])
        .failOffsetX([-20, 20])
        .onStart((e) => {
          startY.set(dragY.get());
          startQueueShown.set(queueShown.get());
          draggingQueue.set(queueOpen.get());
          directionPending.set(!queueOpen.get());
        })
        .onUpdate((e) => {
          if (directionPending.get()) {
            if (Math.abs(e.translationY) < SWIPE_DIRECTION_DECIDED) return;
            directionPending.set(false);
            draggingQueue.set(e.translationY < 0);
          }
          if (draggingQueue.get()) {
            queueShown.set(clamp(startQueueShown.get() - e.translationY / queueTravel, 0, 1));
          } else if (e.translationY > 0 && progress.get() >= 1) {
            dragY.set(startY.get() + e.translationY);
          }
        })
        .onEnd((e, success) => {
          if (directionPending.get()) {
            // Barely moved before lifting: a flick can still say which way it was going.
            directionPending.set(false);
            draggingQueue.set(e.velocityY < 0);
          }
          if (draggingQueue.get()) {
            const wasOpen = queueOpen.get();
            const moved = wasOpen ? e.translationY : -e.translationY;
            const speed = wasOpen ? e.velocityY : -e.velocityY;
            // Where the swipe was going decides: an easy flick is enough, and pulling back cancels.
            const flip =
              success &&
              moved > QUEUE_MIN_MOVE &&
              moved + project(speed) > queueTravel * QUEUE_COMMIT_DISTANCE;
            const open = flip ? !wasOpen : wasOpen;
            queueOpen.set(open);
            queueShown.set(
              withSpring(open ? 1 : 0, { ...QUEUE_SETTLE, velocity: -e.velocityY / queueTravel })
            );
            if (flip) scheduleOnRN(setActiveTab, open ? 'queue' : 'player');
          } else if (
            success &&
            (e.translationY > DISMISS_DISTANCE || e.velocityY > DISMISS_VELOCITY)
          ) {
            animateClosed(e.velocityY);
            swipeClosed.set(swipeClosed.get() + 1);
          } else {
            dragY.set(withSpring(0, { ...SNAP_BACK, velocity: e.velocityY }));
          }
        }),
    [
      animateClosed,
      swipeClosed,
      directionPending,
      dragY,
      draggingQueue,
      progress,
      queueOpen,
      queueShown,
      queueTravel,
      startQueueShown,
      startY,
    ]
  );

  // One instance per detector: a gesture object can't be attached to two views.
  const headerGesture = useMemo(() => makeVerticalGesture(), [makeVerticalGesture]);
  const songGesture = useMemo(() => makeVerticalGesture(), [makeVerticalGesture]);
  const queueGesture = useMemo(() => makeVerticalGesture(), [makeVerticalGesture]);
  // On the list itself: a pull down closes the queue, but only one that starts with the list at
  // its top. Started anywhere else it fails at once, so the list scrolls with no delay.
  const queueListGesture = useMemo(
    () =>
      makeVerticalGesture()
        .manualActivation(true)
        // Explicit worklets: the Babel plugin only finds callbacks on chains that start at `Gesture.`.
        .onTouchesDown((e, state) => {
          'worklet';
          const touch = e.allTouches[0];
          if (!touch || queueScrollY.get() > 1) {
            state.fail();
            return;
          }
          listTouchX.set(touch.absoluteX);
          listTouchY.set(touch.absoluteY);
        })
        .onTouchesMove((e, state) => {
          'worklet';
          const touch = e.allTouches[0];
          if (!touch) return;
          const dx = Math.abs(touch.absoluteX - listTouchX.get());
          const dy = touch.absoluteY - listTouchY.get();
          if (queueScrollY.get() > 1 || dy < -PULL_SLOP || (dx > PULL_SLOP && dx > dy)) {
            state.fail();
          } else if (dy > PULL_SLOP) {
            state.activate();
          }
        }),
    [listTouchX, listTouchY, makeVerticalGesture, queueScrollY]
  );

  /** Where the morph starts and ends when nothing was measured: a dot just above the tabs. */
  const fallback: MorphOrigin = useMemo(() => {
    const size = 44;
    const box = {
      x: (screenWidth - size) / 2,
      y: screenHeight - insets.bottom - 90,
      width: size,
      height: size,
      radius: size / 2,
    };
    return { box, art: box };
  }, [insets.bottom, screenHeight, screenWidth]);

  // The sheet is a window that grows from the deck's shape to the whole screen (its corners
  // with it). Only it changes size: the content inside keeps the screen's size and position,
  // so nothing in the player is laid out again while it moves.
  const sheetStyle = useAnimatedStyle(() => {
    redraw.get();
    const p = progress.get();
    const { box } = origin.get() ?? fallback;
    const drag = dragY.get();
    return {
      left: lerp(box.x, 0, p),
      top: lerp(box.y, drag, p),
      width: lerp(box.width, screenWidth, p),
      height: lerp(box.height, screenHeight, p),
      borderRadius: lerp(box.radius, interpolate(drag, [0, 120], [0, DRAG_RADIUS], 'clamp'), p),
      // Fades over the orb as it lands, so the orb shows before the spring has fully settled.
      opacity: interpolate(p, [0, LANDED], [0, 1], 'clamp'),
      display: shown.get() || !coverMeasured.get() ? 'flex' : 'none',
      // Laid out but closed (being measured), it must not take taps meant for the orb under it.
      pointerEvents: shown.get() ? 'auto' : 'none',
    };
  });
  const sheetContentStyle = useAnimatedStyle(() => {
    const p = progress.get();
    const { box } = origin.get() ?? fallback;
    return {
      opacity: interpolate(p, CONTENT_IN, [0, 1], 'clamp'),
      transform: [
        { translateX: -lerp(box.x, 0, p) },
        { translateY: -lerp(box.y, dragY.get(), p) + dragY.get() * p },
      ],
    };
  });
  // The cover flies between the deck's artwork and its place in the player. It is laid out once
  // at its full size and only moved and scaled: animating its size made every frame a layout
  // pass that a React render mid-open could hold up (the cover lagged behind, then jumped), and
  // the image was decoded at the orb's size, so it arrived soft and sharpened at the hand-off.
  const flyingCoverStyle = useAnimatedStyle(() => {
    redraw.get();
    const p = progress.get();
    const { art } = origin.get() ?? fallback;
    const box = artworkSize * artScale.get();
    const size = box * coverScale.get();
    const top = insets.top + PLAYER_HEADER_HEIGHT + (coverMeasured.get() ? coverTop.get() : 24);
    const x = lerp(art.x, (screenWidth - size) / 2, p);
    const y = lerp(art.y, top + (box - size) / 2 + dragY.get(), p);
    const width = lerp(art.width, size, p);
    const height = lerp(art.height, size, p);
    const scaleX = width / artworkSize;
    const scaleY = height / artworkSize;
    return {
      opacity: shown.get() && p < 1 ? interpolate(p, [0, LANDED], [0, 1], 'clamp') : 0,
      // Corners before the scale, so they come out at the size they should look.
      borderRadius: lerp(art.radius, COVER_RADIUS, p) / Math.max(Math.min(scaleX, scaleY), 0.01),
      transform: [
        // Scaling is about the centre: move the centre to where the box's centre goes.
        { translateX: x + width / 2 - artworkSize / 2 },
        { translateY: y + height / 2 - artworkSize / 2 },
        { scaleX },
        { scaleY },
      ],
    };
  });
  const onArtLayout = useCallback(
    (top: number) => {
      // Only called once the art area has been laid out, so this is the real place.
      coverTop.set(top);
      coverMeasured.set(true);
    },
    [coverMeasured, coverTop]
  );
  // The song is gone early in the move, so it never shows through the rising queue.
  const playerLayerStyle = useAnimatedStyle(() => {
    const shown = clamp(queueShown.get(), 0, 1);
    return {
      opacity: Math.max(0, 1 - shown * 2.5),
      transform: [{ translateY: shown * -48 }],
    };
  });
  const queueLayerStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - clamp(queueShown.get(), 0, 1)) * queueTravel }],
  }));

  useEffect(() => {
    // While the player is open, back always closes it (never the app behind it).
    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!openRef.current) return false;
      handleBack();
      return true;
    });
    return () => backHandler.remove();
  }, [handleBack]);

  // Stable objects, so a re-render of the player doesn't send these views new style props:
  // fewer commits racing the styles the animation sets.
  const sheetColors = useMemo(() => ({ backgroundColor: colors.background }), [colors.background]);
  const sheetFrame = useMemo(
    () => ({ width: screenWidth, height: screenHeight, paddingTop: insets.top }),
    [insets.top, screenHeight, screenWidth]
  );
  const coverFrame = useMemo(
    () => ({ backgroundColor: colors.raised, width: artworkSize, height: artworkSize }),
    [artworkSize, colors.raised]
  );

  if (!currentSong) return null;

  const backdropUri = currentSong.image?.[0]?.link || currentSong.image?.[1]?.link;
  const coverUri =
    currentSong.image?.[2]?.link || currentSong.image?.[1]?.link || currentSong.image?.[0]?.link;

  return (
    <>
      <Animated.View style={[styles.sheet, sheetColors, sheetStyle]}>
        <Animated.View style={[styles.sheetContent, sheetFrame, sheetContentStyle]}>
          <Backdrop uri={backdropUri} />

          <GestureDetector gesture={headerGesture}>
            <View>
              <PlayerHeader
                activeTab={activeTab}
                queueShown={queueShown}
                onBack={handleBack}
                onOptionsPress={() => setPlayerDrawerOpen(true)}
              />
            </View>
          </GestureDetector>

          <View style={styles.content}>
            <Animated.View
              pointerEvents={activeTab === 'player' ? 'auto' : 'none'}
              style={[styles.layer, playerLayerStyle]}
            >
              <GestureDetector gesture={songGesture}>
                <View style={styles.content}>
                  <PlayerTab
                    currentSong={currentSong}
                    artistName={artistName}
                    artworkSize={artworkSize}
                    screenWidth={screenWidth}
                    queueIndex={queueIndex}
                    prevSong={prevSong}
                    nextSong={nextSong}
                    queueCount={queueCount}
                    bottomInset={insets.bottom}
                    isOpen={isOpen && activeTab === 'player'}
                    onOpenQueue={openQueue}
                    morph={progress}
                    onArtLayout={onArtLayout}
                    artScale={artScale}
                  />
                </View>
              </GestureDetector>
            </Animated.View>

            <Animated.View
              pointerEvents={activeTab === 'queue' ? 'auto' : 'none'}
              style={[styles.layer, queueLayerStyle]}
            >
              <QueueTab
                playerOpen={isOpen}
                visible={activeTab === 'queue'}
                dragGesture={queueGesture}
                listGesture={queueListGesture}
                scrollOffset={queueScrollY}
              />
            </Animated.View>
          </View>
        </Animated.View>
      </Animated.View>

      {/* Above the sheet: the cover on its way between the deck and the player. */}
      <Animated.View
        pointerEvents='none'
        style={[styles.flyingCover, coverFrame, flyingCoverStyle]}
      >
        {coverUri ? (
          <CachedImage source={{ uri: coverUri }} style={StyleSheet.absoluteFill} />
        ) : null}
      </Animated.View>

      {playerDrawerOpen && (
        <NewPlayerDrawer
          isVisible={playerDrawerOpen}
          onClose={() => setPlayerDrawerOpen(false)}
          song={currentSong}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  // Its position, size and corners are animated (sheetStyle); the content keeps the screen's.
  sheet: {
    position: 'absolute',
    zIndex: 999,
    // Android draws by elevation too; keep the player above the app-wide bottom deck.
    elevation: 40,
    overflow: 'hidden',
  },
  sheetContent: { position: 'absolute', left: 0, top: 0 },
  // Laid out at the player's cover size in the corner; the animation moves and scales it.
  flyingCover: {
    position: 'absolute',
    left: 0,
    top: 0,
    zIndex: 1000,
    elevation: 41,
    overflow: 'hidden',
  },
  content: { flex: 1 },
  layer: { ...StyleSheet.absoluteFill },
});
