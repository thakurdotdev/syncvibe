import TrackPlayer, { type Progress } from '@rntp/player';
import { useLayoutEffect, useState } from 'react';
import { useAppActive } from './useAppActive';
import { useFullPlayerOpen } from '@/stores/playerStore';

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let sample: Progress | undefined;

// The deck and orb share one clock. Remote-only ticks don't need a native read.
function tick() {
  sample = undefined;
  listeners.forEach((read) => read());
  sample = undefined;
}

export function subscribeProgress(read: () => void) {
  listeners.add(read);
  if (!timer) timer = setInterval(tick, 1000);
  return () => {
    listeners.delete(read);
    if (!listeners.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

export function useDeckVisible() {
  const active = useAppActive();
  const covered = useFullPlayerOpen((s) => s.open);
  return active && !covered;
}

const empty: Progress = { position: 0, duration: 0, buffered: 0, cached: 0 };

export function useTrackProgress(): Progress {
  return useNativeProgress(useDeckVisible());
}

export function useNativeProgress(active: boolean): Progress {
  const [progress, setProgress] = useState(() => (active ? TrackPlayer.getProgress() : empty));

  useLayoutEffect(() => {
    if (!active) return;
    const update = (next: Progress) => {
      setProgress((prev) =>
        prev.position === next.position && prev.duration === next.duration ? prev : next
      );
    };
    update(TrackPlayer.getProgress());
    return subscribeProgress(() => update((sample ??= TrackPlayer.getProgress())));
  }, [active]);

  return progress;
}
