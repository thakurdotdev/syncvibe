import type { Recognition } from '@/modules/assistant-voice';

export type ListenCallbacks = {
  onPartial: (text: string) => void;
  onReady?: (capturedAt?: number) => void;
  onEndOfSpeech?: () => void;
};

// Navigation may finish after the first partial or even the final result. Keep only
// the latest state, and let the destination claim this recording exactly once.
export function startEntry(start: (callbacks: ListenCallbacks) => Promise<Recognition[] | null>) {
  let listener: ListenCallbacks | undefined;
  let readyAt: number | undefined;
  let partial = '';
  let ended = false;
  const result = start({
    onReady: (at) => {
      readyAt = at ?? Date.now();
      listener?.onReady?.(readyAt);
    },
    onPartial: (value) => {
      partial = value;
      listener?.onPartial(value);
    },
    onEndOfSpeech: () => {
      ended = true;
      listener?.onEndOfSpeech?.();
    },
  });
  // A startup error can arrive before the screen attaches.
  void result.catch(() => {});
  return (callbacks: ListenCallbacks) => {
    if (listener) throw new Error('Recording already in use.');
    listener = callbacks;
    if (readyAt !== undefined) callbacks.onReady?.(readyAt);
    if (partial) callbacks.onPartial(partial);
    if (ended) callbacks.onEndOfSpeech?.();
    return result;
  };
}

// One native recognizer serves both the header and the screen. Only its current
// owner may stop it or restore playback, even if an old promise settles later.
export function createVoiceSessions(
  player: { getVolume(): number; setVolume(value: number): void },
  playing: () => boolean,
  cancelNative: (id: number) => void
) {
  let serial = 0;
  let owner: ReturnType<typeof create> | undefined;
  const quiet = 0.15;

  function create() {
    const id = ++serial;
    let previous: number | undefined;
    try {
      if (playing()) {
        const volume = player.getVolume();
        if (Number.isFinite(volume) && volume > quiet) {
          player.setVolume(quiet);
          previous = volume;
        }
      }
    } catch {
      // Playback may not be initialized yet.
    }
    function done() {
      if (owner?.id !== id) return;
      owner = undefined;
      try {
        if (previous !== undefined && Math.abs(player.getVolume() - quiet) < 0.01)
          player.setVolume(previous);
      } catch {
        // The player may have shut down during recognition.
      }
    }
    return {
      id,
      current: (): boolean => owner?.id === id,
      done,
      cancel() {
        if (owner?.id !== id) return;
        done();
        cancelNative(id);
      },
    };
  }
  return {
    start() {
      owner?.cancel();
      owner = create();
      return owner;
    },
    busy: () => !!owner,
  };
}

// Android may finish speech and then report NO_MATCH instead of returning its last transcript.
// A cancelled session resolves null and must never be treated as a completed utterance.
export async function captureRequest(
  listen: (callbacks: ListenCallbacks) => Promise<Recognition[] | null>,
  callbacks: ListenCallbacks,
  finishedManually: () => boolean
) {
  let ended = false;
  let last = '';
  try {
    const results = await listen({
      ...callbacks,
      onPartial(value) {
        last = value.trim();
        callbacks.onPartial(value);
      },
      onEndOfSpeech() {
        ended = true;
        callbacks.onEndOfSpeech?.();
      },
    });
    if (results === null) return null;
    if (results[0]?.text?.trim()) return { results, recovered: false };
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (
      !last ||
      !(ended || finishedManually()) ||
      (code !== 'ERR_VOICE_NO_SPEECH' && code !== 'ERR_VOICE_TIMEOUT')
    )
      throw error;
  }
  if (!last || !(ended || finishedManually())) return null;
  return { results: [{ text: last }], recovered: true };
}
