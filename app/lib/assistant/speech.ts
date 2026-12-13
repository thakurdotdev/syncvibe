import { PermissionsAndroid, Platform } from 'react-native';
import { voice, type Recognition } from '@/modules/assistant-voice';

// A route or deep link alone must never switch the microphone on.
let requestedAt = 0;
export function requestVoice() {
  requestedAt = Date.now();
}
export function consumeVoiceRequest() {
  const requested = Date.now() - requestedAt < 5000;
  requestedAt = 0;
  return requested;
}

export async function microphone() {
  if (Platform.OS !== 'android' || !voice)
    throw new Error('Voice requires an updated Android build. You can type instead.');
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
  if (result !== PermissionsAndroid.RESULTS.GRANTED)
    throw new Error('Microphone access is off. Type a request or allow it in Android settings.');
}

async function recognize<T>(onPartial: (text: string) => void, start: () => Promise<T>) {
  if (!voice) return null;
  const subscription = voice.addListener('partial', ({ text }) => onPartial(text));
  try {
    return await start();
  } catch {
    throw new Error('Couldn’t hear that. Try again or type your request.');
  } finally {
    subscription.remove();
  }
}

// Recipient choices and confirmations always use the recognizer's first final result.
export function listen(locale: string, onPartial: (text: string) => void) {
  return recognize(onPartial, () => voice!.listen(locale));
}

export function listenForRequest(onPartial: (text: string) => void) {
  return recognize<Recognition[] | null>(onPartial, async () => {
    if (voice?.listenCandidates) return voice.listenCandidates();
    const text = await voice?.listen('auto');
    return text ? [{ text }] : null;
  });
}
