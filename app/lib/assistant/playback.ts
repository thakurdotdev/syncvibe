type Snapshot = {
  songId: string | null;
  playing: boolean;
  buffering?: boolean;
  positionSec?: number;
};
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
        // Give a load already buffering on the right track one more bounded
        // window. A paused, unrelated or missing player gets no extension.
        const loading = goal.action === 'play' && state.songId === goal.songId && state.buffering;
        const remaining = end + (loading ? timeout : 0) - Date.now();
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

// While the timeout screen is visible, listen for a late native or remote
// receipt without polling or issuing another play command.
export function watchLateStart(
  songId: string,
  read: () => Snapshot | null,
  subscribe: Subscribe,
  onStarted: () => void
) {
  let listening = true;
  const unsubscribe = subscribe(check);
  function stop() {
    if (!listening) return;
    listening = false;
    unsubscribe();
  }
  function check() {
    if (!listening) return;
    const state = read();
    if (!state || (state.songId && state.songId !== songId && state.playing)) return stop();
    if (reached({ songId, action: 'play' }, state)) {
      stop();
      onStarted();
    }
  }
  check();
  return stop;
}
