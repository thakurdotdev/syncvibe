type Snapshot = { songId: string | null; playing: boolean; positionSec?: number };
type Goal = {
  songId: string;
  action: 'play' | 'pause' | 'resume' | 'next' | 'previous';
  targetId?: string;
  playing?: boolean;
  restart?: boolean;
};
type Subscribe = (listener: () => void) => () => void;

export function reached(goal: Goal, state: Snapshot) {
  if (!state.songId) return false;
  if (goal.action === 'next' || goal.action === 'previous')
    return (
      state.songId === goal.targetId &&
      state.playing === (goal.playing ?? true) &&
      (state.songId !== goal.songId ||
        (goal.restart === true && state.positionSec !== undefined && state.positionSec < 2))
    );
  return goal.songId === state.songId && state.playing === (goal.action !== 'pause');
}

// Subscribe before reading to cover a transition during dispatch. Native state can
// settle after the last store event, so keep a bounded fallback observation.
export async function waitForPlayback(
  goal: Goal,
  read: () => Snapshot | null,
  active: () => boolean,
  // A shared load may take 8s to settle and a stalled stream can switch
  // quality after 4s. Events still complete the wait immediately.
  timeout = goal.action === 'play' ? 12000 : 5000,
  subscribe?: Subscribe,
  signal?: AbortSignal
) {
  if (!active() || signal?.aborted) return false;
  return new Promise<boolean>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = Date.now() + timeout;
    const unsubscribe = subscribe?.(check);
    function stop() {
      clearTimeout(timer);
      unsubscribe?.();
      signal?.removeEventListener('abort', cancel);
    }
    function cancel() {
      stop();
      resolve(false);
    }
    function check() {
      clearTimeout(timer);
      try {
        if (!active() || signal?.aborted) return cancel();
        const state = read();
        if (!state) return cancel();
        if (reached(goal, state)) {
          stop();
          resolve(true);
          return;
        }
        const remaining = end - Date.now();
        if (remaining <= 0) return cancel();
        timer = setTimeout(check, Math.min(remaining, subscribe ? 350 : 150));
      } catch (error) {
        stop();
        reject(error);
      }
    }
    signal?.addEventListener('abort', cancel);
    check();
  });
}
