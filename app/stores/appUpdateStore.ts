import { reportProblem } from '@/lib/crashReports';
import { AppUpdater, type VerifyResult } from '@/modules/app-updater';
import { api } from '@/utils/hooks/useApi';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { File } from 'expo-file-system';
import { AppState, Linking, Platform } from 'react-native';
import { create } from 'zustand';

export interface AppUpdate {
  id: number;
  version: string;
  releaseNotes: string | null;
  downloadUrl: string | null;
  critical: boolean;
  createdAt: string;
  sha256?: string | null;
  /** Older servers send this as a string. */
  fileSize?: number | string | null;
}

export type UpdatePhase = 'idle' | 'downloading' | 'verifying' | 'ready' | 'permission' | 'error';

interface AppUpdateState {
  latest: AppUpdate | null;
  isUpdateAvailable: boolean;
  phase: UpdatePhase;
  bytesDownloaded: number;
  totalBytes: number;
  /** No progress for a while: the sheet offers the browser instead of waiting forever. */
  stalled: boolean;
  errorMessage: string | null;
  sheetVisible: boolean;
}

/** Where versions up to 1.34.0 remembered their DownloadManager download. */
const OLD_SAVED_DOWNLOAD_KEY = 'app-update-download';
const LAST_PROMPTED_KEY = 'last-notified-update-version';
const CHECK_DELAY_MS = 3000;
/** Progress reaches the sheet at most this often, so a fast connection doesn't redraw it constantly. */
const PROGRESS_EVERY_MS = 250;
/** No new bytes for this long counts as stalled: the sheet offers the browser. */
const STALL_MS = 20_000;
const STALL_CHECK_MS = 2000;

const DAMAGED_MESSAGE = 'The download was damaged. Please try again.';
const VERIFY_MESSAGES: Record<Exclude<VerifyResult, 'ok'>, string> = {
  missing: DAMAGED_MESSAGE,
  size: DAMAGED_MESSAGE,
  checksum: DAMAGED_MESSAGE,
  corrupt: DAMAGED_MESSAGE,
  'wrong-package': 'This update is for a different build of SyncVibe.',
  'wrong-signature':
    "This update can't replace the SyncVibe you have installed. Reinstall the app from the download page.",
  downgrade: 'You already have a newer build of SyncVibe.',
};

export const CURRENT_APP_VERSION = Constants.expoConfig?.version || '1.0.0';

export const useAppUpdateStore = create<AppUpdateState>(() => ({
  latest: null,
  isUpdateAvailable: false,
  phase: 'idle',
  bytesDownloaded: 0,
  totalBytes: 0,
  stalled: false,
  errorMessage: null,
  sheetVisible: false,
}));

const { getState, setState } = useAppUpdateStore;

/**
 * The download in progress. The app downloads the APK itself, as a browser does: Android's own
 * DownloadManager, used up to 1.34.0, left it queued for good on some phones (Android 17 among
 * them) while the same link downloaded fine in the browser. A step that waited checks this is
 * still its download before going on, so a cancel or a new try wins.
 */
let download: { abort: AbortController; version: string } | null = null;
/** The version downloaded and checked, waiting for Android's installer. */
let readyVersion: string | null = null;
/** When the download last moved, and whether its stall has been reported. */
let progress = { bytes: 0, at: 0, reported: false };
let stallTimer: ReturnType<typeof setInterval> | null = null;
/** The app went to the background during this download. */
let backgrounded = false;
/** Android cut a download off in the background: it starts again once the app is in front. */
let restartWhenActive = false;

const isNewerVersion = (current: string, latest: string): boolean => {
  const currentParts = current.split('.').map(Number);
  const latestParts = latest.split('.').map(Number);
  for (let i = 0; i < Math.max(currentParts.length, latestParts.length); i++) {
    const curr = currentParts[i] || 0;
    const lat = latestParts[i] || 0;
    if (lat > curr) return true;
    if (curr > lat) return false;
  }
  return false;
};

const fileSizeOf = (update: AppUpdate | null): number => Number(update?.fileSize) || 0;

const fail = (errorMessage: string) => {
  setState({ phase: 'error', errorMessage, stalled: false, sheetVisible: true });
};

const stopStallWatch = () => {
  if (stallTimer) clearInterval(stallTimer);
  stallTimer = null;
};

const startStallWatch = (version: string) => {
  stopStallWatch();
  stallTimer = setInterval(() => {
    if (Date.now() - progress.at < STALL_MS || getState().stalled) return;
    setState({ stalled: true });
    if (progress.reported) return;
    progress.reported = true;
    reportProblem({
      kind: 'update',
      reason: 'download-stalled',
      description: `${version} · ${progress.bytes} bytes`,
    });
  }, STALL_CHECK_MS);
};

/** Stops the download, if one is running, and frees the APK. */
const discardDownload = async () => {
  stopStallWatch();
  download?.abort.abort();
  download = null;
  readyVersion = null;
  restartWhenActive = false;
  await AppUpdater?.cleanup().catch(() => {});
};

const verifyDownload = async (version: string) => {
  if (!AppUpdater) return;
  setState({ phase: 'verifying', stalled: false, errorMessage: null });
  const { latest } = getState();
  const size = fileSizeOf(latest);

  let result: VerifyResult;
  try {
    result = await AppUpdater.verify(version, latest?.sha256 ?? null, size || null);
  } catch {
    result = 'missing';
  }
  if (result !== 'ok') {
    await discardDownload();
    fail(VERIFY_MESSAGES[result]);
    return;
  }

  readyVersion = version;
  setState({ phase: 'ready' });
  // Someone watching the sheet goes straight to the installer. Otherwise it waits to be asked,
  // because a system dialog shouldn't appear out of nowhere in the middle of listening.
  if (getState().sheetVisible && AppState.currentState === 'active') await installUpdate();
  else setState({ sheetVisible: true });
};

const failureMessage = (message: string) =>
  /ENOSPC|no space|space left/i.test(message)
    ? 'Not enough free space. Free up some storage and try again.'
    : /\b(403|404|410|5\d\d)\b/.test(message)
      ? "The update isn't available right now. Try again later."
      : 'The connection dropped before the download finished. Please try again.';

const beginDownload = async () => {
  const { latest, phase } = getState();
  if (phase === 'downloading' || phase === 'verifying' || !latest?.downloadUrl) return;
  // A build without the native module can still get the update through the browser.
  if (!AppUpdater) {
    await openUpdateInBrowser();
    return;
  }

  await discardDownload();
  const mine = { abort: new AbortController(), version: latest.version };
  download = mine;
  backgrounded = AppState.currentState !== 'active';
  progress = { bytes: 0, at: Date.now(), reported: false };
  setState({
    phase: 'downloading',
    bytesDownloaded: 0,
    totalBytes: fileSizeOf(latest),
    stalled: false,
    errorMessage: null,
  });
  startStallWatch(latest.version);

  try {
    const target = new File(await AppUpdater.apkUri(latest.version));
    if (target.exists) target.delete();
    let shownAt = 0;
    const file = await File.createDownloadTask(latest.downloadUrl, target, {
      signal: mine.abort.signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        if (download !== mine) return;
        const now = Date.now();
        if (bytesWritten !== progress.bytes)
          progress = { ...progress, bytes: bytesWritten, at: now };
        if (now - shownAt < PROGRESS_EVERY_MS && bytesWritten !== totalBytes) return;
        shownAt = now;
        setState({
          bytesDownloaded: bytesWritten,
          totalBytes: totalBytes > 0 ? totalBytes : fileSizeOf(latest),
          stalled: false,
        });
      },
    }).downloadAsync();
    if (download !== mine) return;
    stopStallWatch();
    download = null;
    if (!file) throw new Error('The download stopped before it finished');
    await verifyDownload(mine.version);
  } catch (err) {
    // Cancelled, or replaced by a new try.
    if (download !== mine) return;
    stopStallWatch();
    download = null;
    await AppUpdater.cleanup().catch(() => {});
    // Android may cut the connection of an app in the background: it starts again in front.
    if (backgrounded && AppState.currentState !== 'active') {
      restartWhenActive = true;
      setState({ phase: 'idle', bytesDownloaded: 0, stalled: false });
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    reportProblem({
      kind: 'update',
      reason: 'download-failed',
      description: `${mine.version} · ${progress.bytes} bytes · ${message}`.slice(0, 500),
    });
    fail(failureMessage(message));
  }
};

export const openUpdateInBrowser = async () => {
  const url = getState().latest?.downloadUrl;
  if (url) await Linking.openURL(url).catch(() => {});
};

/** A button's press passes an event: the download takes no arguments. */
export const startUpdate = () => {
  void beginDownload();
};

export const cancelUpdate = async () => {
  await discardDownload();
  setState({ phase: 'idle', bytesDownloaded: 0, stalled: false, errorMessage: null });
};

export const installUpdate = async () => {
  if (!AppUpdater || !readyVersion) return;
  try {
    if (!(await AppUpdater.canInstall())) {
      setState({ phase: 'permission', sheetVisible: true });
      return;
    }
    setState({ phase: 'ready' });
    await AppUpdater.install(readyVersion);
  } catch (err) {
    console.error('Failed to open the system installer:', err);
    await discardDownload();
    fail("Couldn't open Android's installer. Please try again.");
  }
};

export const openInstallPermissionSettings = async () => {
  await AppUpdater?.openInstallSettings().catch(() => {});
};

export const showUpdateSheet = () => setState({ sheetVisible: true });

export const hideUpdateSheet = () => {
  const { latest, isUpdateAvailable } = getState();
  if (latest?.critical && isUpdateAvailable) return;
  setState({ sheetVisible: false });
};

const checkForUpdate = async () => {
  try {
    await AsyncStorage.removeItem(OLD_SAVED_DOWNLOAD_KEY).catch(() => {});
    const { data } = await api.get('/api/app-update/latest');
    const latest: AppUpdate | null = data?.latest ?? null;
    const available = !!latest && isNewerVersion(CURRENT_APP_VERSION, latest.version);
    setState({ latest, isUpdateAvailable: available });

    // This also drops the APK of the install that just happened.
    if (!available) {
      await discardDownload();
      return;
    }

    // Downloaded on an earlier visit and not installed yet: it needn't download again.
    const kept =
      AppUpdater &&
      (await AppUpdater.verify(
        latest.version,
        latest.sha256 ?? null,
        fileSizeOf(latest) || null
      ).catch(() => 'missing' as const)) === 'ok';
    if (kept) {
      readyVersion = latest.version;
      setState({ phase: 'ready' });
    } else {
      await discardDownload();
    }

    const lastPrompted = await AsyncStorage.getItem(LAST_PROMPTED_KEY);
    if (kept || latest.critical || lastPrompted !== latest.version) {
      setState({ sheetVisible: true });
      await AsyncStorage.setItem(LAST_PROMPTED_KEY, latest.version);
    }
  } catch (err) {
    console.error('Failed to check for updates:', err);
  }
};

const onAppStateChange = (state: string) => {
  if (state !== 'active') {
    if (download) backgrounded = true;
    return;
  }
  if (restartWhenActive) {
    restartWhenActive = false;
    void beginDownload();
  }
  // Back from Android's settings, where the user may have just allowed installs.
  else if (getState().phase === 'permission') void installUpdate();
};

/** Starts the update check and returns how to stop it. Android only: iOS can't install an APK. */
export const initAppUpdates = (): (() => void) => {
  if (Platform.OS !== 'android') return () => {};
  const timer = setTimeout(checkForUpdate, CHECK_DELAY_MS);
  const subscription = AppState.addEventListener('change', onAppStateChange);
  return () => {
    clearTimeout(timer);
    subscription.remove();
    stopStallWatch();
  };
};

/** Release notes as lines to show: commit messages carry merge titles and trailers nobody needs. */
export const parseReleaseNotes = (notes: string | null | undefined): string[] =>
  (notes || '')
    .split('\n')
    .map((line) =>
      line
        .trim()
        .replace(/^[-*•\s]+/, '')
        .replace(/\*\*/g, '')
    )
    .filter((line) => line && !/^(merge pull request|co-authored-by:|🤖)/i.test(line));
