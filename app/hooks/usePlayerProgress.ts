import { subscribeProgress, useDeckVisible, useNativeProgress } from '@/hooks/useTrackProgress';
import { useEffect, useState } from 'react';
import { remoteProgress } from '@/lib/player';
import { remoteDeviceOf, usePlayerSessionStore } from '@/stores/playerSessionStore';
import { usePlayerStore } from '@/stores/playerStore';

/** In rooms the phone plays locally even when another device plays personal music. */
export const usePlayerProgress = () => {
  const visible = useDeckVisible();
  const inRoom = usePlayerStore((s) => s.activePlayerMode === 'group');
  const remote = usePlayerSessionStore((s) => (!inRoom && remoteDeviceOf(s) ? s.playback : null));
  const native = useNativeProgress(visible && !remote);
  // Stop the clock while covered, but keep the remote timeline for the closing animation.
  const playing = visible && remote?.timeline.playing;
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!playing) return;
    return subscribeProgress(() => setTick((n) => n + 1));
  }, [playing]);

  return remote ? (remoteProgress() ?? native) : native;
};
