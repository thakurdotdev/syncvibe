import { requireOptionalNativeModule } from 'expo';

export type VerifyResult =
  | 'ok'
  | 'missing'
  | 'size'
  | 'checksum'
  | 'corrupt'
  | 'wrong-package'
  | 'wrong-signature'
  | 'downgrade';

interface AppUpdaterNative {
  /** Where to download a version's APK to, as a file:// address in the app's own files. */
  apkUri(version: string): Promise<string>;
  verify(version: string, sha256: string | null, size: number | null): Promise<VerifyResult>;
  canInstall(): Promise<boolean>;
  openInstallSettings(): Promise<void>;
  install(version: string): Promise<void>;
  /** Removes downloaded APKs, and any download older versions left queued with the system. */
  cleanup(): Promise<void>;
}

/** Null on iOS and on any build made before this module existed. */
export const AppUpdater = requireOptionalNativeModule<AppUpdaterNative>('AppUpdater');
