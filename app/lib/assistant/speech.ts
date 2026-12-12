import { PermissionsAndroid, Platform } from 'react-native';
import { voice } from '@/modules/assistant-voice';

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

export async function listen(locale: string, onPartial: (text: string) => void) {
  if (!voice) return null;
  const subscription = voice.addListener('partial', ({ text }) => onPartial(text));
  try {
    return await voice.listen(locale);
  } catch {
    throw new Error('Couldn’t hear that. Try again or type your request.');
  } finally {
    subscription.remove();
  }
}
