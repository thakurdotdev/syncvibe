export type PlayerTab = 'player' | 'queue';
export type PlayerTarget = PlayerTab | 'closing' | 'closed';

export interface PlayerMotion {
  target: PlayerTarget;
  tab: PlayerTab;
  revision: number;
}

export const CLOSED_PLAYER: PlayerMotion = { target: 'closed', tab: 'player', revision: 0 };

/** The outgoing tab stays visible for the whole shrink into the deck. */
export function movePlayer(from: PlayerMotion, target: PlayerTarget): PlayerMotion {
  'worklet';
  return {
    target,
    tab: target === 'closing' ? from.tab : target === 'closed' ? 'player' : target,
    revision: from.revision + 1,
  };
}

export function playerBackTarget(target: PlayerTarget): PlayerTarget {
  'worklet';
  if (target === 'queue') return 'player';
  return target === 'player' ? 'closing' : 'closed';
}

/** A partial drag has no vote until release. A committed close must finish even if its spring stopped. */
export function settledPlayer(current: PlayerMotion, expectedRevision: number) {
  'worklet';
  if (current.revision !== expectedRevision) return null;
  const target = current.target === 'closing' ? 'closed' : current.target;
  return {
    motion: movePlayer(current, target),
    progress: target === 'closed' ? 0 : 1,
    queueShown: target === 'queue' ? 1 : 0,
  };
}
