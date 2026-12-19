import { requireOptionalNativeModule } from 'expo';

export type Recognition = { text: string; confidence?: number | null };

interface AssistantVoice {
  addListener(
    event: 'partial',
    listener: (event: { text: string; sessionId?: number }) => void
  ): { remove(): void };
  addListener(event: 'level', listener: (event: { value: number }) => void): { remove(): void };
  addListener(
    event: 'ready',
    listener: (event: { capturedAt?: number; sessionId?: number }) => void
  ): { remove(): void };
  addListener(
    event: 'endOfSpeech',
    listener: (event: { sessionId?: number }) => void
  ): { remove(): void };
  canRecord?(): boolean;
  prepare?(): Promise<void>;
  release?(): Promise<void>;
  listen(locale: string): Promise<string | null>;
  listenSession?(id: number, locale: 'auto'): Promise<Recognition[] | null>;
  listenSession?(id: number, locale: string): Promise<string | null>;
  cancelSession?(id: number): Promise<void>;
  listenCandidates?(): Promise<Recognition[] | null>;
  speak(text: string, locale: string): Promise<string | null>;
  stopListening?(): Promise<void>;
  cancel(): Promise<void>;
}

export const voice = requireOptionalNativeModule<AssistantVoice>('SyncVibeVoice');
