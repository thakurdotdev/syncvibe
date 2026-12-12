import { requireOptionalNativeModule } from 'expo';

interface AssistantVoice {
  addListener(event: 'partial', listener: (event: { text: string }) => void): { remove(): void };
  addListener(event: 'level', listener: (event: { value: number }) => void): { remove(): void };
  listen(locale: string): Promise<string | null>;
  speak(text: string, locale: string): Promise<string | null>;
  stopListening?(): Promise<void>;
  cancel(): Promise<void>;
}

export const voice = requireOptionalNativeModule<AssistantVoice>('SyncVibeVoice');
