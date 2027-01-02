import { create } from 'zustand';
import type { Song } from '@/types/song';

/**
 * Your listening as the server shares it between your devices (see server/src/socket/player).
 * lib/player.ts keeps it up to date and makes the player follow it. The web has the same store
 * in client/src/stores/playerSessionStore.js: change them together.
 *
 * `playback.active` is the device that plays; every other one is a remote that shows its
 * progress. Until `live` (connected and caught up), the player works on its own as it always did.
 */

export interface PlayerDevice {
  deviceId: string;
  name: string;
  mobile: boolean;
  volume?: number;
  beforeMute?: number;
}

export interface QueueItem {
  id: string;
  song: Song;
  autoplay?: boolean;
}

export interface Playback {
  rev: number;
  queueRev: number;
  itemId: string | null;
  song: Song | null;
  timeline: { playing: boolean; positionMs: number; anchorAt: number };
  jumps: number;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  autoplay: boolean;
  active: PlayerDevice | null;
  activeOnline: boolean;
  serverTime: number;
}

interface PlayerSessionState {
  live: boolean;
  deviceId: string | null;
  playback: Playback | null;
  items: QueueItem[];
  queueRev: number;
  devices: PlayerDevice[];
  /**
   * Catching up with your other devices, shown on the orb while the app opens: `syncing`
   * from connecting until the session arrives, then `synced`. `at` is when that attempt began.
   */
  sync: { state: 'idle' | 'syncing' | 'synced'; at: number };
  /**
   * How the connection to your other devices is: `online`, `weak` (answers are slow or missing:
   * changes play here at once and catch up), `offline` (this phone plays on its own until it's
   * back). Null before the first connection, when there is nothing to say.
   */
  link: 'online' | 'weak' | 'offline' | null;
  /** The device that was playing when this phone went offline, if it wasn't this one. */
  lostRemote: PlayerDevice | null;
}

export const usePlayerSessionStore = create<PlayerSessionState>(() => ({
  live: false,
  deviceId: null,
  playback: null,
  items: [],
  queueRev: 0,
  devices: [],
  sync: { state: 'idle', at: 0 },
  link: null,
  lostRemote: null,
}));

export const sessionState = () => usePlayerSessionStore.getState();

/** The device playing, if it's another one: this one is then a remote control. */
export const remoteDeviceOf = ({ live, playback, deviceId }: PlayerSessionState) =>
  live && playback?.active && playback.active.deviceId !== deviceId ? playback.active : null;

export const useRemoteDevice = () => usePlayerSessionStore(remoteDeviceOf);

/**
 * Where your music plays, for the players that show it: the other device playing (if any), and
 * whether it has dropped off, in which case the server has paused and play means "here".
 */
export const usePlayingOn = () => {
  const remote = useRemoteDevice();
  const reachable = usePlayerSessionStore((s) => s.playback?.activeOnline !== false);
  const deviceId = usePlayerSessionStore((s) => s.deviceId);
  return { remote, offline: Boolean(remote && !reachable), deviceId };
};

export type LinkNotice = { kind: 'offline' | 'weak'; lostRemote: PlayerDevice | null } | null;

/**
 * What to say about the connection under the player, if anything: `offline` (with the device
 * you were controlling, if any, which this phone can't reach now) or `weak`.
 */
export const useLinkNotice = (): LinkNotice => {
  const link = usePlayerSessionStore((s) => s.link);
  const lostRemote = usePlayerSessionStore((s) => s.lostRemote);
  if (link === 'offline') return { kind: 'offline', lostRemote };
  if (link === 'weak') return { kind: 'weak', lostRemote: null };
  return null;
};
