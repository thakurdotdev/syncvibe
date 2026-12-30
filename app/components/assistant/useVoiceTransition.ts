import { useCallback, useLayoutEffect, useRef } from 'react';
import { AppState, BackHandler, useWindowDimensions, type View } from 'react-native';
import { router, useNavigation } from 'expo-router';
import {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { beginHandoff, libraryOrigin, roomOrigin, voiceOrigin } from '@/lib/assistant/motion';
import { measureRect, orbOrigin, type MorphRect } from '@/lib/playerMorph';
import { EASE_OUT } from '@/lib/motion';
import type { useAssistant } from '@/lib/assistant/useAssistant';

type Assistant = ReturnType<typeof useAssistant>;
export function useVoiceTransition(
  { success, destination, cancel, visible }: Assistant,
  info: boolean
) {
  const returnOrb = success && (destination === 'control' || destination === 'none');
  const navigation = useNavigation();
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const progress = useSharedValue(reduced ? 1 : 0);
  const closing = useRef(false);
  const resultRef = useRef<View>(null);
  const flight = useSharedValue<{ from: MorphRect; to: MorphRect } | null>(null);
  const returning = useSharedValue(false);
  useLayoutEffect(() => {
    progress.set(withTiming(1, { duration: 230, easing: EASE_OUT }));
  }, [progress]);
  // Keep open can interrupt an automatic exit, including while the cover is being measured.
  const autoClosing = useRef(false);
  useLayoutEffect(() => {
    if (success || !autoClosing.current) return;
    closing.current = false;
    autoClosing.current = false;
    flight.set(null);
    progress.set(withTiming(1, { duration: 170, easing: EASE_OUT }));
  }, [success, flight, progress]);
  const leave = useCallback(() => {
    if (!closing.current) return;
    if (!navigation.isFocused() || AppState.currentState !== 'active') {
      closing.current = false;
      flight.set(null);
      progress.set(1);
      return;
    }
    const disc = orbOrigin.get()?.art;
    if (flight.get() && disc && destination === 'control') beginHandoff({ disc });
    if (router.canGoBack()) router.back();
    else router.navigate('/(tabs)/home');
  }, [navigation, flight, progress, destination]);
  const close = useCallback(async () => {
    if (closing.current || !navigation.isFocused()) return;
    closing.current = true;
    autoClosing.current = success;
    if (!success) cancel();
    if (reduced) {
      leave();
      return;
    }
    returning.set(success);
    if (success) {
      const to = returnOrb
        ? voiceOrigin.get()
        : destination === 'library'
          ? libraryOrigin.get()
          : destination === 'room'
            ? roomOrigin.get()
            : orbOrigin.get()?.art;
      const from = await measureRect(resultRef.current, 16);
      if (!closing.current) return;
      if (to && from && to.y < height && to.x < width) flight.set({ from, to });
    }
    progress.set(
      withTiming(0, { duration: success ? 250 : 190, easing: EASE_OUT }, (finished) => {
        if (finished) scheduleOnRN(leave);
      })
    );
  }, [
    navigation,
    returnOrb,
    cancel,
    success,
    destination,
    reduced,
    leave,
    returning,
    flight,
    height,
    width,
    progress,
  ]);
  useLayoutEffect(() => {
    if (!visible || info) return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      void close();
      return true;
    });
    return () => handler.remove();
  }, [visible, info, close]);
  const surface = useAnimatedStyle(() => {
    const origin = voiceOrigin.get();
    const p = progress.get(),
      t = 1 - p;
    if (returning.get() || !origin) return { opacity: p, transform: [{ scale: 1 - t * 0.035 }] };
    const start = origin.width / width;
    return {
      opacity: Math.min(1, p * 3),
      borderRadius: (t * width) / 2,
      transform: [
        { translateX: t * (origin.x + (origin.width - width) / 2) },
        { translateY: t * (origin.y + (origin.height - height) / 2) },
        { scaleX: p + t * start },
        { scaleY: p + (t * origin.height) / height },
      ],
    };
  });
  const flying = useAnimatedStyle(() => {
    const path = flight.get();
    if (!path) return { opacity: 0 };
    const { from, to } = path;
    const t = 1 - progress.get();
    return {
      opacity: 1,
      width: from.width,
      height: from.height,
      left: from.x,
      top: from.y,
      transform: [
        { translateX: t * (to.x - from.x + (to.width - from.width) / 2) },
        { translateY: t * (to.y - from.y + (to.height - from.height) / 2) },
        { scale: 1 + t * (Math.min(to.width, to.height) / from.width - 1) },
      ],
    };
  });
  const original = useAnimatedStyle(() => ({ opacity: flight.get() ? 0 : 1 }));
  return { surface, close, flying, original, resultRef, returnOrb };
}
