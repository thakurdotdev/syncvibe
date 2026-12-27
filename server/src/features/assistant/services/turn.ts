import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

const turns = new AsyncLocalStorage<string>();
export const turnId = () => turns.getStore();

export function withTurn<T>(id: unknown, run: () => T) {
  const valid =
    typeof id === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id);
  return turns.run(valid ? id : randomUUID(), run);
}

// A slow adapter may not implement cancellation. Stop waiting and ignore late results.
export async function withinTurn<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let abort!: () => void;
  const canceled = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([work(), canceled]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
