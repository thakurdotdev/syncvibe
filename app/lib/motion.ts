import { Easing, FadeIn, ReduceMotion } from 'react-native-reanimated';

/**
 * Motion presets for the app (the native twin of client/src/lib/motion.js).
 *
 * Rules these encode:
 *  - Finger involved → spring (carries velocity through interruptions). Otherwise timing.
 *  - Springs use the designer form { duration, dampingRatio }; no overshoot unless a
 *    gesture carried momentum.
 *  - Timing is ease-out for enter/exit, ease-in-out for on-screen movement, never ease-in.
 *  - Press feedback 100–150ms; small state changes 150–200ms; other UI < 300ms. Sheets are the
 *    exception: they travel the height of the screen, and at 300ms that read as a pop.
 *  - Every preset honours the system Reduce Motion setting.
 */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
export const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);
/**
 * Leaving like a magnet pulls it: a gentle start that gathers speed and ends on a snap, so
 * whatever is going gets out of the way decisively instead of drifting to a stop.
 */
export const EASE_MAGNET = Easing.bezier(0.6, 0, 0.9, 0.4);

const system = ReduceMotion.System;

/** Default settle, no overshoot: indicators, things that move after a tap. */
export const SPRING = { duration: 300, dampingRatio: 1, reduceMotion: system } as const;
/** Snap back after a drag (pass `velocity` from the gesture). */
export const SPRING_SNAP = { duration: 400, dampingRatio: 0.8, reduceMotion: system } as const;
/** Sheets and drawers (pass `velocity` when a drag released it). */
export const SPRING_SHEET = { duration: 300, dampingRatio: 0.8, reduceMotion: system } as const;
/** Release after a press: settles back to rest without bounce. */
export const SPRING_PRESS = { duration: 250, dampingRatio: 1, reduceMotion: system } as const;

/** Press-in feedback: shown immediately on touch, under 150ms. */
export const PRESS_IN = { duration: 120, easing: EASE_OUT, reduceMotion: system } as const;
/** Selection indicators switched often (tens of times a session): barely-there move. */
export const INDICATOR = { duration: 140, easing: EASE_IN_OUT, reduceMotion: system } as const;
/** Small state changes (chips, toggles). */
export const STATE = { duration: 180, easing: EASE_OUT, reduceMotion: system } as const;
/** Popovers and menus appearing; exits are faster than enters. */
export const ENTER = { duration: 200, easing: EASE_OUT, reduceMotion: system } as const;
export const EXIT = { duration: 140, easing: EASE_OUT, reduceMotion: system } as const;

/**
 * Sheet opening from a tap, the way iOS sheets move: starts fast so the first frame already
 * moves, then glides into place.
 */
export const SHEET_OPEN = { duration: 480, easing: EASE_SHEET, reduceMotion: system } as const;
/**
 * Sheet leaving on its own (backdrop, back, a choice made): the same glide, quicker than it
 * arrived. A swipe down springs instead, at the finger's speed.
 */
export const SHEET_CLOSE = { duration: 300, easing: EASE_SHEET, reduceMotion: system } as const;
/** Long enough for a sheet to close, before something else opens where it was. */
export const SHEET_CLOSE_WAIT_MS = SHEET_CLOSE.duration + 30;

/** Press-down scale: cards and buttons, full-width rows (less, they're wide), small icon buttons. */
export const PRESS_SCALE = 0.97;
export const ROW_PRESS_SCALE = 0.98;
export const BUTTON_PRESS_SCALE = 0.92;
/**
 * Holds back press feedback on things inside a scrolling list. Without it, every row under your
 * finger dips each time you start to scroll. A real tap still shows it.
 */
export const LIST_PRESS_DELAY = 70;
/**
 * Fade-in for a cover in a list as it arrives. Short enough to feel instant; one already in
 * memory (components/ui/CachedImage) appears in the first frame.
 */
export const IMAGE_FADE_MS = 120;

/**
 * A page's content arriving after its spinner: a short fade, so it settles in instead of
 * replacing the spinner in one frame. See hooks/useArrival, which skips it for cached content.
 */
export const CONTENT_IN = FadeIn.duration(200).easing(EASE_OUT).reduceMotion(system);

/** Popovers start here, never from 0. */
export const POP_FROM_SCALE = 0.95;

/** Where a flick would come to rest: a fast short swipe commits, a slow long one doesn't. */
export function project(velocity: number, decelerationRate = 0.998) {
  'worklet';
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** The further past an edge, the less the element follows. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55) {
  'worklet';
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}
