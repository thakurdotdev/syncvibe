import TrackPlayer from '@rntp/player';
import { usePlayerStore } from '@/stores/playerStore';
import { createVoiceSessions, startEntry, type ListenCallbacks } from './voiceEntry';
import { AppState, PermissionsAndroid, Platform } from 'react-native';
import { voice, type Recognition } from '@/modules/assistant-voice';

const sessions = createVoiceSessions(
  TrackPlayer,
  () => {
    const player = usePlayerStore.getState();
    return player.activePlayerMode !== 'group' && player.isPlaying;
  },
  (id) => {
    if (voice?.cancelSession && voice.listenSession && speakingId !== id)
      void voice.cancelSession(id).catch(() => {});
    else void voice?.cancel().catch(() => {});
  }
);

let speakingId: number | undefined;
export async function readBack(session: VoiceSession, text: string, locale: string) {
  speakingId = session.id;
  try {
    const result = await voice?.speak(text, locale);
    return session.current() ? result : null;
  } finally {
    if (speakingId === session.id) speakingId = undefined;
  }
}

export const startVoiceSession = sessions.start;
export type VoiceSession = ReturnType<typeof startVoiceSession>;

export function releaseIdleVoice() {
  if (!sessions.busy() && !entry) void voice?.release?.().catch(() => {});
}

export type VoiceEntry = {
  userId: string;
  tappedAt: number;
  session?: VoiceSession;
  attach?: ReturnType<typeof startEntry>;
};
let entry: VoiceEntry | undefined;
let cleanup: (() => void) | undefined;

export function pendingVoiceRequest() {
  return entry;
}

export function discardVoiceRequest(expected = entry) {
  if (expected !== entry) return;
  const current = entry;
  entry = undefined;
  cleanup?.();
  cleanup = undefined;
  current?.session?.cancel();
}

// Only an explicit orb tap with existing permission may start capture during navigation.
export function requestVoice(userId: string | number) {
  if (entry || sessions.busy() || AppState.currentState !== 'active') return false;
  const request: VoiceEntry = { userId: String(userId), tappedAt: Date.now() };
  entry = request;
  const discard = () => discardVoiceRequest(request);
  const timer = setTimeout(discard, 5000);
  const subscription = AppState.addEventListener('change', (state) => {
    if (state !== 'active') discard();
  });
  cleanup = () => {
    clearTimeout(timer);
    subscription.remove();
  };
  if (voice?.canRecord?.()) {
    const session = startVoiceSession();
    request.session = session;
    request.attach = startEntry((callbacks) => listenForRequest(session, callbacks));
  }
  return true;
}

export function consumeVoiceRequest(userId: string | number) {
  if (!entry) return;
  if (entry.userId !== String(userId) || Date.now() - entry.tappedAt >= 5000) {
    discardVoiceRequest();
    return;
  }
  const current = entry;
  entry = undefined;
  cleanup?.();
  cleanup = undefined;
  return current;
}

export async function microphone() {
  if (Platform.OS !== 'android' || !voice)
    throw new Error('Voice requires an updated Android build. You can type instead.');
  const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(permission)) return;
  const result = await PermissionsAndroid.request(permission);
  if (result !== PermissionsAndroid.RESULTS.GRANTED)
    throw new Error('Microphone access is off. Type a request or allow it in Android settings.');
}

function voiceErrorMessage(error: unknown) {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  switch (code) {
    case 'ERR_VOICE_SOURCE':
      return 'Audio input changed. Tap again and repeat your request.';
    case 'ERR_VOICE_NO_SPEECH':
      return 'Didn’t catch that. Tap to try again.';
    case 'ERR_VOICE_NETWORK':
      return 'Speech service needs a connection. Try again or type.';
    case 'ERR_VOICE_BUSY':
      return 'Microphone is busy. Wait a moment and try again.';
    case 'ERR_VOICE_AUDIO':
      return 'Couldn’t access the microphone. Check if another app is using it.';
    case 'ERR_VOICE_PERMISSION':
      return 'Microphone access is off. Allow it in Android settings.';
    case 'ERR_VOICE_LANGUAGE':
      return 'Voice language pack unavailable on this phone. You can type instead.';
    case 'ERR_VOICE_TIMEOUT':
      return 'Listening timed out. Tap to try again.';
    case 'ERR_VOICE_UNAVAILABLE':
      return 'Voice recognition is unavailable on this phone. You can type instead.';
    default:
      return 'Couldn’t hear that. Try again or type your request.';
  }
}

async function recognize<T>(
  session: VoiceSession,
  callbacks: ListenCallbacks | ((text: string) => void),
  start: () => Promise<T>
) {
  if (!voice) return null;
  const { onPartial, onReady, onEndOfSpeech } =
    typeof callbacks === 'function' ? { onPartial: callbacks } : callbacks;
  const matches = (id?: number) =>
    session.current() && (!voice?.listenSession || id === session.id);
  const subs = [
    voice.addListener('partial', ({ text, sessionId }) => {
      if (matches(sessionId)) onPartial(text);
    }),
  ];
  if (onReady && voice.prepare)
    subs.push(
      voice.addListener('ready', (event) => {
        if (matches(event?.sessionId)) onReady(event?.capturedAt);
      })
    );
  if (onEndOfSpeech && voice.prepare)
    subs.push(
      voice.addListener('endOfSpeech', (event) => {
        if (matches(event?.sessionId)) onEndOfSpeech();
      })
    );
  try {
    const result = await start();
    return session.current() ? result : null;
  } catch (error) {
    if (!session.current()) return null;
    throw Object.assign(new Error(voiceErrorMessage(error)), {
      code: (error as { code?: string } | null)?.code,
    });
  } finally {
    for (const sub of subs) sub.remove();
  }
}

// Recipient choices and confirmations always use the recognizer's first final result.
export function listen(
  session: VoiceSession,
  locale: string,
  callbacks: ListenCallbacks | ((text: string) => void)
) {
  return recognize(session, callbacks, () =>
    voice?.listenSession ? voice.listenSession(session.id, locale) : voice!.listen(locale)
  );
}

export function listenForRequest(
  session: VoiceSession,
  callbacks: ListenCallbacks | ((text: string) => void)
) {
  return recognize<Recognition[] | null>(session, callbacks, async () => {
    if (voice?.listenSession) return voice.listenSession(session.id, 'auto');
    if (voice?.listenCandidates) return voice.listenCandidates();
    const text = await voice?.listen('auto');
    return text ? [{ text }] : null;
  }).finally(session.done);
}
