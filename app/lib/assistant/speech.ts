import { startActivityAsync, ResultCode } from 'expo-intent-launcher';

// Android's recognition activity owns the microphone and returns only its transcript.
export async function listen(locale: string) {
  const result = await startActivityAsync('android.speech.action.RECOGNIZE_SPEECH', {
    extra: {
      'android.speech.extra.LANGUAGE_MODEL': 'free_form',
      'android.speech.extra.LANGUAGE': locale,
      'android.speech.extra.PROMPT': 'Ask SyncVibe',
    },
  });
  if (result.resultCode === ResultCode.Canceled) return null;
  const extra = result.extra as Record<string, unknown> | undefined;
  const matches = extra?.['android.speech.extra.RESULTS'];
  if (!Array.isArray(matches) || typeof matches[0] !== 'string') throw new Error('No transcript');
  return matches[0];
}
