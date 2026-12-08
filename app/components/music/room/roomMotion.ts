import { EASE_OUT } from '@/lib/motion';
import { cubicBezier, FadeIn, ReduceMotion } from 'react-native-reanimated';

export const ROOM_NOTICE_ENTER = FadeIn.duration(180)
  .easing(EASE_OUT)
  .reduceMotion(ReduceMotion.System);

export const ROOM_STATE_TIMING = {
  transitionDuration: 140,
  transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
} as const;
