import Avatar from '@/components/chat/Avatar';
import { CachedImage } from '@/components/ui/CachedImage';
import PressableScale from '@/components/ui/PressableScale';
import { useGroupMusic } from '@/context/GroupMusicContext';
import { useTheme } from '@/context/ThemeContext';
import { BUTTON_PRESS_SCALE, EASE_MAGNET, EXIT, ROW_PRESS_SCALE } from '@/lib/motion';
import { useGroupInviteStore } from '@/stores/groupMusic/groupInviteStore';
import { dropMoment, showMoment, useIslandStore, type MomentLeading } from '@/stores/islandStore';
import { paletteFor } from '@/theme/color';
import { typography } from '@/theme/typography';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

/*
 * Moments drop in at the top of the screen. A plain one ("Pinned", "Couldn't save") is a small
 * capsule in the opposite theme's colours, centred, so it reads at a glance and covers little. One
 * about someone (a message, a room invite) is a full-width card with their picture. A finger on
 * either holds it; it slides back up when its time is up, or straight away when swiped up.
 */

const SIDE = 12;
const CARD_HEIGHT = 64;
const CAPSULE_HEIGHT = 44;
/** With more waiting, the one showing gives way after this long. */
const HURRY_MS = 1600;
const DISMISS_DRAG = -22;

const system = ReduceMotion.System;
const ENTER = { duration: 420, dampingRatio: 0.82, reduceMotion: system } as const;
const LEAVE = { duration: 220, easing: EASE_MAGNET, reduceMotion: system } as const;
const SETTLE = { duration: 260, dampingRatio: 1, reduceMotion: system } as const;

const onRooms = (path: string) => path === '/group-music';

const ICONS = {
  success: 'checkmark-circle',
  error: 'alert-circle',
  info: 'information-circle',
} as const;

const Leading = memo(function Leading({ leading }: { leading: MomentLeading }) {
  const { colors } = useTheme();
  if (leading.kind === 'avatar') {
    return <Avatar name={leading.name} profilepic={leading.pic ?? undefined} size='sm' />;
  }
  if (leading.kind === 'image') {
    return (
      <CachedImage
        source={{ uri: leading.uri }}
        style={[styles.image, { backgroundColor: colors.raised }]}
      />
    );
  }
  return (
    <View style={[styles.icon, { backgroundColor: colors.raised }]}>
      <Ionicons
        name={ICONS[leading.icon]}
        size={21}
        color={leading.icon === 'error' ? colors.destructive : colors.foreground}
      />
    </View>
  );
});

/** Room invites become moments wherever you are, except on Rooms, which asks in its own sheet. */
function useInviteMoments(pathname: string) {
  const invite = useGroupInviteStore((s) => s.pendingInvite);
  const { acceptInvite } = useGroupMusic();
  const shownFor = useRef<string | null>(null);

  useEffect(() => {
    if (!invite) {
      if (shownFor.current) dropMoment(`invite-${shownFor.current}`);
      shownFor.current = null;
      return;
    }
    if (shownFor.current === invite.groupId || onRooms(pathname)) return;
    shownFor.current = invite.groupId;
    showMoment({
      key: `invite-${invite.groupId}`,
      title: `${invite.inviterName} invited you`,
      subtitle: invite.groupName,
      leading: { kind: 'avatar', name: invite.inviterName, pic: invite.inviterPic },
      action: { label: 'Join', onPress: acceptInvite },
      onPress: () => router.navigate('/(tabs)/group-music'),
      duration: 8000,
      hideOn: onRooms,
    });
  }, [invite, pathname, acceptInvite]);
}

function TopIsland() {
  const { colors, theme, palette, materialYou } = useTheme();
  // The capsule wears the other theme: dark on a light screen, light on a dark one.
  const inverse = useMemo(
    () => paletteFor(palette, materialYou)[theme === 'dark' ? 'light' : 'dark'],
    [palette, materialYou, theme]
  );
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const current = useIslandStore((s) => s.current);
  const waiting = useIslandStore((s) => s.queue.length);
  const next = useIslandStore((s) => s.next);
  useInviteMoments(pathname);

  const shown = useSharedValue(0);
  const drag = useSharedValue(0);
  const away = useSharedValue(1);
  const time = useSharedValue(1);
  const duration = useSharedValue(1);
  /** On its way out; a second leave does nothing. */
  const leaving = useSharedValue(false);

  const finish = useCallback(() => {
    leaving.set(false);
    drag.set(0);
    away.set(1);
    next();
  }, [away, drag, leaving, next]);

  const leave = useCallback(() => {
    if (leaving.get()) return;
    leaving.set(true);
    cancelAnimation(time);
    shown.set(
      withTiming(0, LEAVE, (done) => {
        if (done) scheduleOnRN(finish);
      })
    );
  }, [finish, shown, leaving, time]);

  const run = useCallback(
    (ms: number) => {
      duration.set(ms);
      time.set(
        withTiming(0, { duration: ms, easing: Easing.linear }, (done) => {
          if (done) scheduleOnRN(leave);
        })
      );
    },
    [duration, leave, time]
  );

  // Each new moment (or the same one again) drops in and starts its time. Its time runs unseen:
  // no bar counts it down.
  const hidden = current?.hideOn?.(pathname) ?? false;
  useEffect(() => {
    if (!current) return;
    if (hidden || current.duration <= 0) {
      if (shown.get() > 0) leave();
      else finish();
      return;
    }
    leaving.set(false);
    shown.set(withSpring(1, ENTER));
    time.set(1);
    run(current.duration);
    AccessibilityInfo.announceForAccessibility(
      [current.title, current.subtitle].filter(Boolean).join('. ')
    );
    // `current` is a new object only for a new moment or a repeat, which is when this restarts.
  }, [current, hidden, finish, shown, leave, leaving, run, time]);

  // Something else is waiting: this one stays only a moment longer.
  useEffect(() => {
    if (!current || !waiting || leaving.get()) return;
    if (time.get() * duration.get() > HURRY_MS) {
      cancelAnimation(time);
      time.set(1);
      run(HURRY_MS);
    }
  }, [waiting, current, run, time, duration, leaving]);

  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-6, 6])
        .onBegin(() => {
          cancelAnimation(time);
        })
        .onUpdate((e) => {
          // Up follows the finger; down only gives a little.
          drag.set(e.translationY < 0 ? e.translationY : e.translationY * 0.15);
        })
        .onEnd((e) => {
          if (e.translationY < DISMISS_DRAG || e.velocityY < -500) {
            // No time left: the touch ending won't start it running again.
            time.set(0);
            drag.set(withTiming(-CARD_HEIGHT - 30, EXIT));
            away.set(
              withTiming(0, EXIT, (done) => {
                if (done) scheduleOnRN(finish);
              })
            );
          } else {
            drag.set(withSpring(0, SETTLE));
          }
        })
        .onFinalize(() => {
          // A touch that didn't dismiss it lets its time run on from where it was.
          if (time.get() > 0) {
            time.set(
              withTiming(
                0,
                { duration: duration.get() * time.get(), easing: Easing.linear },
                (done) => {
                  if (done) scheduleOnRN(leave);
                }
              )
            );
          }
        }),
    [away, drag, duration, finish, leave, time]
  );

  const frameStyle = useAnimatedStyle(() => {
    const k = shown.get();
    return {
      opacity: interpolate(k, [0, 0.35], [0, 1], 'clamp') * away.get(),
      transform: [
        { translateY: interpolate(k, [0, 1], [-28, 0]) + drag.get() },
        { scale: interpolate(k, [0, 1], [0.94, 1]) },
      ],
    };
  });

  if (!current || hidden) return null;

  const press = () => {
    current.onPress?.();
    leave();
  };
  const subtitle =
    current.count > 1 && current.leading?.kind === 'avatar' && current.subtitle
      ? `${current.count} new · ${current.subtitle}`
      : current.subtitle;
  // About someone or something (a picture, a second line): a card. Otherwise, a capsule.
  const card = Boolean(subtitle) || (current.leading != null && current.leading.kind !== 'icon');
  const shadow =
    theme === 'dark' ? '0 12px 28px -10px rgba(0,0,0,0.7)' : '0 12px 28px -12px rgba(0,0,0,0.3)';
  const label = [current.title, subtitle].filter(Boolean).join('. ');
  const actionPress = () => {
    current.action?.onPress();
    leave();
  };

  return (
    <View
      pointerEvents='box-none'
      style={[styles.layer, { top: insets.top + 8 }, card ? null : styles.layerCentred]}
    >
      <GestureDetector gesture={gesture}>
        <Animated.View
          accessibilityLiveRegion='polite'
          style={[
            card ? styles.card : styles.capsule,
            card
              ? { backgroundColor: colors.card, borderColor: colors.hairline }
              : { backgroundColor: inverse.card },
            { boxShadow: shadow },
            frameStyle,
          ]}
        >
          <PressableScale
            onPress={press}
            scaleTo={ROW_PRESS_SCALE}
            accessibilityRole={current.onPress ? 'button' : 'text'}
            accessibilityLabel={label}
            style={card ? styles.cardBody : styles.capsuleBody}
          >
            {card && current.leading ? <Leading leading={current.leading} /> : null}
            {!card && current.leading?.kind === 'icon' ? (
              <Ionicons
                name={ICONS[current.leading.icon]}
                size={19}
                color={current.leading.icon === 'error' ? inverse.destructive : inverse.foreground}
              />
            ) : null}
            <View style={card ? styles.text : styles.capsuleText}>
              <Text
                style={[
                  card ? styles.title : styles.capsuleTitle,
                  { color: card ? colors.foreground : inverse.foreground },
                ]}
                numberOfLines={card && subtitle ? 1 : 2}
              >
                {current.title}
              </Text>
              {subtitle ? (
                <Text
                  style={[styles.subtitle, { color: colors.mutedForeground }]}
                  numberOfLines={1}
                >
                  {subtitle}
                </Text>
              ) : null}
            </View>
          </PressableScale>
          {current.action ? (
            card ? (
              <PressableScale
                onPress={actionPress}
                scaleTo={BUTTON_PRESS_SCALE}
                hitSlop={8}
                accessibilityRole='button'
                accessibilityLabel={`${current.action.label}: ${current.title}`}
                style={[styles.cardAction, { backgroundColor: colors.primary }]}
              >
                <Text style={[styles.cardActionText, { color: colors.primaryForeground }]}>
                  {current.action.label}
                </Text>
              </PressableScale>
            ) : (
              <PressableScale
                onPress={actionPress}
                scaleTo={BUTTON_PRESS_SCALE}
                hitSlop={10}
                accessibilityRole='button'
                accessibilityLabel={`${current.action.label}: ${current.title}`}
                style={[styles.capsuleAction, { borderLeftColor: inverse.border }]}
              >
                <Text style={[styles.capsuleActionText, { color: inverse.foreground }]}>
                  {current.action.label}
                </Text>
              </PressableScale>
            )
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    left: SIDE,
    right: SIDE,
    zIndex: 9998,
    // Android layers by elevation: above the player and the bottom bar.
    elevation: 50,
  },
  layerCentred: { alignItems: 'center' },
  card: {
    minHeight: CARD_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 11, minWidth: 0 },
  capsule: {
    minHeight: CAPSULE_HEIGHT,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: CAPSULE_HEIGHT / 2,
  },
  capsuleBody: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 16,
    paddingRight: 18,
    paddingVertical: 11,
  },
  capsuleText: { flexShrink: 1 },
  capsuleTitle: { ...typography.labelMd, fontSize: 14, lineHeight: 19 },
  capsuleAction: {
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingLeft: 14,
    paddingRight: 18,
    borderLeftWidth: StyleSheet.hairlineWidth,
  },
  capsuleActionText: { ...typography.labelMd, fontSize: 14 },
  image: { width: 42, height: 42, borderRadius: 11 },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  title: { ...typography.labelLg, fontSize: 14.5, letterSpacing: -0.15 },
  subtitle: { ...typography.bodySm, fontSize: 12.5, marginTop: 1 },
  cardAction: { height: 36, paddingHorizontal: 16, borderRadius: 18, justifyContent: 'center' },
  cardActionText: { ...typography.labelMd, fontSize: 13.5 },
});

export default memo(TopIsland);
