import type { MorphRect } from '@/lib/playerMorph';
import { makeMutable } from 'react-native-reanimated';

export const voiceOrigin = makeMutable<MorphRect | null>(null);
export const libraryOrigin = makeMutable<MorphRect | null>(null);
export const roomOrigin = makeMutable<MorphRect | null>(null);

// Keep the visual handoff above navigation so it can finish after the assistant unmounts.
export type Handoff = { recipient: string; body: string } | { room: string } | { disc: MorphRect };
let show: ((value: Handoff) => void) | undefined;
export function observeHandoff(listener: (value: Handoff) => void) {
  show = listener;
  return () => {
    if (show === listener) show = undefined;
  };
}
export const beginHandoff = (value: Handoff) => show?.(value);
