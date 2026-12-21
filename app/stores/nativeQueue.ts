type Track = { mediaId?: string };

type QueueEditor<T> = {
  removeMediaItems: (start: number, end: number) => void;
  insertMediaItems: (index: number, tracks: T[]) => void;
  addMediaItems: (tracks: T[]) => void;
};

/** Native notification controls can only step through items already in the player.
 * Keep the matching neighbours on both sides so the active item and preload survive. */
export function syncQueueWindow<T extends Track>(
  player: QueueEditor<T>,
  queue: Track[],
  active: number,
  before: T[],
  after: T[]
) {
  let left = 0;
  while (
    left < active &&
    left < before.length &&
    queue[active - left - 1].mediaId === before[before.length - left - 1].mediaId
  )
    left++;

  let right = 0;
  while (
    active + 1 + right < queue.length &&
    right < after.length &&
    queue[active + 1 + right].mediaId === after[right].mediaId
  )
    right++;

  // Edit the tail first while the original indexes still apply. Trim before adding.
  const end = active + 1 + right;
  if (end < queue.length) player.removeMediaItems(end, queue.length);
  if (left < active) player.removeMediaItems(0, active - left);
  if (left < before.length) player.insertMediaItems(0, before.slice(0, before.length - left));
  if (right < after.length) player.addMediaItems(after.slice(right));
}
