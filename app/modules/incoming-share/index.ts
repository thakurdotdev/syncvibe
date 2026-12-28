import { requireOptionalNativeModule } from 'expo';

export interface SharedFile {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
}

export const incomingShare = requireOptionalNativeModule<{
  updateShortcuts(ids: string[], names: string[], avatars: string[]): Promise<void>;
  addListener(event: 'share', listener: () => void): { remove(): void };
  take(
    limit: number,
    maxBytes: number
  ): Promise<
    | { text: string; files: SharedFile[]; shortcut: string }
    | { open: string }
    | { error: string }
    | null
  >;
}>('IncomingShare');
