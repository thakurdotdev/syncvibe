type Snapshot = { songId: string | null; playing: boolean };
type Goal = { songId: string; action: 'play' | 'pause' | 'resume' | 'next' | 'previous' };

export function reached(goal: Goal, state: Snapshot) {
  if (!state.songId) return false;
  if (goal.action === 'next' || goal.action === 'previous') return state.songId !== goal.songId;
  return goal.songId === state.songId && state.playing === (goal.action !== 'pause');
}

// Observe the player itself. The UI store optimistically changes before audio starts.
export async function waitForPlayback(
  goal: Goal,
  read: () => Snapshot | null,
  active: () => boolean,
  timeout = 5000
) {
  const end = Date.now() + timeout;
  while (active()) {
    const state = read();
    if (!state) return false;
    if (reached(goal, state)) return true;
    if (Date.now() >= end) break;
    await new Promise<void>((resolve) => setTimeout(resolve, 150));
  }
  return false;
}
