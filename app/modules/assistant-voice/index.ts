import { type NativeModule, requireOptionalNativeModule } from 'expo';

interface AssistantVoice extends NativeModule<{ partial: (event: { text: string }) => void }> {
  listen(locale: string): Promise<string | null>;
  speak(text: string, locale: string): Promise<string | null>;
  cancel(): Promise<void>;
}

export const voice = requireOptionalNativeModule<AssistantVoice>('SyncVibeVoice');
