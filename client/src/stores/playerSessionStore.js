import { create } from 'zustand';

/**
 * Your listening as the server shares it between your devices (see server/src/socket/player).
 * lib/player.js keeps it up to date and makes the player follow it. The app has the same store
 * in app/stores/playerSessionStore.ts: change them together.
 *
 * `playback.active` is the device that plays; every other one is a remote that shows its
 * progress. Until `live` (connected and caught up), the player works on its own as it always did.
 */
export const usePlayerSessionStore = create(() => ({
  live: false,
  deviceId: null,
  playback: null,
  /** Queue items `{ id, song }` in play order, as of `queueRev`. */
  items: [],
  queueRev: 0,
  /** Your devices online now: `{ deviceId, name, mobile, volume? }`. */
  devices: [],
  /** Playback moved here, but the browser won't start sound until the page is tapped. */
  needsTap: false,
  /**
   * How the connection to your other devices is: `online`, `weak` (answers are slow or missing:
   * changes play here at once and catch up), `offline` (this browser plays on its own until
   * it's back). Null before the first connection, when there is nothing to say.
   */
  link: null,
  /** The device that was playing when this browser went offline, if it wasn't this one. */
  lostRemote: null,
}));

export const sessionState = () => usePlayerSessionStore.getState();

/** The device playing, if it's another one: this one is then a remote control. */
export const remoteDeviceOf = ({ live, playback, deviceId }) =>
  live && playback?.active && playback.active.deviceId !== deviceId ? playback.active : null;

export const useRemoteDevice = () => usePlayerSessionStore(remoteDeviceOf);
export const usePlayerDevices = () => usePlayerSessionStore((s) => s.devices);

/**
 * Where your music plays, for the players that show it: the other device playing (if any), and
 * whether it has dropped off, in which case the server has paused and play means "here".
 */
export const usePlayingOn = () => {
  const remote = useRemoteDevice();
  const reachable = usePlayerSessionStore((s) => s.playback?.activeOnline !== false);
  const deviceId = usePlayerSessionStore((s) => s.deviceId);
  const deviceCount = usePlayerSessionStore((s) => (s.live ? s.devices.length : 0));
  return { remote, offline: Boolean(remote && !reachable), deviceId, deviceCount };
};

/**
 * What to say about the connection under the player, if anything: `offline` (with the device
 * you were controlling, if any, which this browser can't reach now) or `weak`.
 */
export const useLinkNotice = () => {
  const link = usePlayerSessionStore((s) => s.link);
  const lostRemote = usePlayerSessionStore((s) => s.lostRemote);
  if (link === 'offline') return { kind: 'offline', lostRemote };
  if (link === 'weak') return { kind: 'weak', lostRemote: null };
  return null;
};
