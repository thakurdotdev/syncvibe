import TrackPlayer from '@rntp/player';
import { playbackForSync } from '@/stores/trackPlayerState';
import { addNetworkStateListener } from 'expo-network';
import { AppState } from 'react-native';
import type { Socket } from 'socket.io-client';
import { toast } from '@/context/ToastContext';
import { addClockSample, seedClock, serverNow } from '@/stores/groupMusic/roomClock';
import {
  remoteDeviceOf,
  sessionState,
  usePlayerSessionStore,
  type Playback,
  type QueueItem,
} from '@/stores/playerSessionStore';
import {
  setIsRemote,
  setPlayerRouter,
  usePlayerStore,
  type RepeatMode,
} from '@/stores/playerStore';
import {
  bridgeFollow,
  bridgeNativeState,
  bridgeSeek,
  bridgeSetPlaying,
  bridgeSetRepeatMode,
  bridgeSilence,
  setBridgeSync,
} from '@/stores/trackPlayerBridge';
import type { Song } from '@/types/song';
import { getDeviceId } from '@/utils/deviceId';
import { ensureHttpsForSongUrls } from '@/utils/getHttpsUrls';
import { setPlayEndReason } from '@/utils/playEvents';

/*
 * Your player, shared with your other devices through the server (protocol in
 * server/src/socket/player/handlers.ts). The server owns the queue and which device plays; that
 * device's player is the clock, and it says where it is. Every other device is a remote.
 *
 * While live, what the player store is asked to do (play, skip, add to the queue) goes to the
 * server as a command, and `follow` makes this phone do what the server then says. A change you
 * make shows at once, though, without waiting for the server (see `act`): on a slow connection
 * that wait was the whole delay. The native player still moves on by itself when a song ends or
 * a notification button is pressed, even with the app in the background; the bridge tells this
 * module, which tells the server. Offline, the player works on its own as before, and on
 * reconnecting a phone that kept playing takes back what it played if nothing changed elsewhere
 * meanwhile, songs it was given offline included.
 *
 * The web has the same logic in client/src/lib/player.js: change them together.
 */

const COMMAND_TIMEOUT_MS = 8000;
/** The first answer carries the whole queue, which takes a while to arrive on a slow connection. */
const HELLO_TIMEOUT_MS = 30000;
const HELLO_RETRY_MS = 5000;
const PING_EVERY_MS = 20000;
/** While the connection is weak, it's checked more often, to notice when it gets better. */
const PING_WEAK_EVERY_MS = 5000;
/** A ping answered slower than this means changes will feel slow. */
const SLOW_PING_MS = 1500;
/** How often the playing device says where it is, so remotes stay right through stalls. */
const REPORT_EVERY_MS = 10000;
const SEEK_SEND_DELAY_MS = 80;
/** Past this far into a song, "previous" restarts it (as in server/src/socket/player/session.ts). */
const RESTART_THRESHOLD_MS = 3000;

type Command = { type: string; [key: string]: unknown };
type Reply = { ok?: boolean; error?: string; [key: string]: unknown } | null;
type Followed = { songId: string | null; jumps: number | null; active: boolean };

let socket: Socket | null = null;
let pending: Song[] | null = null;
let followed: Followed = { songId: null, jumps: null, active: false };
let pinger: ReturnType<typeof setTimeout> | null = null;
let seekTimer: ReturnType<typeof setTimeout> | null = null;
let helloTimer: ReturnType<typeof setTimeout> | null = null;
let lastReportAt = 0;

/**
 * Changes made here and sent, not answered yet. While there are any, what the server sends is
 * older than them and isn't followed, so it can't undo what you just did.
 */
let holds = 0;
// A socket can reconnect before its previous requests settle.
let connection = 0;
let joining = false;

function resetConnection() {
  connection++;
  joining = false;
  syncing = null;
  if (seekTimer) clearTimeout(seekTimer);
  if (helloTimer) clearTimeout(helloTimer);
  if (pinger) clearTimeout(pinger);
  seekTimer = helloTimer = pinger = null;
  holds = 0;
  pending = null;
  intent = null;
  lead = null;
}
/**
 * What a remote shows of a change it asked for, until it's answered: `playing`, and the position
 * from `at` (this phone's clock).
 */
let intent: { playing: boolean; positionMs: number; at: number } | null = null;
/**
 * This phone's player moved and the server hasn't confirmed it. While the server's playback is
 * still the revision it was then, the phone's player is the truth, and its reports say so.
 */
let lead: { rev: number | undefined } | null = null;

const session = sessionState;
const setSession = (patch: Partial<ReturnType<typeof sessionState>>) =>
  usePlayerSessionStore.setState(patch);
const player = () => usePlayerStore.getState();

const isMe = (device?: { deviceId: string } | null) => device?.deviceId === session().deviceId;
const isActive = () => session().live && isMe(session().playback?.active);
const inRoom = () => player().activePlayerMode === 'group';

/** Whether this phone's player is its own: not while another device is the one playing. */
export const ownsAudio = () => !remoteDeviceOf(session());

export const positionMsOf = (playback: Playback) => {
  const { playing, positionMs, anchorAt } = playback.timeline;
  return playing ? positionMs + Math.max(0, serverNow() - anchorAt) : positionMs;
};

const intentPositionMs = (shown: NonNullable<typeof intent>) =>
  shown.positionMs + (shown.playing ? Math.max(0, Date.now() - shown.at) : 0);

/** Same as `queueHash` in server/src/socket/player/session.ts. */
export const queueHash = (items: { id: string }[]): string => {
  let hash = 0x811c9dc5;
  const mix = (code: number) => {
    hash ^= code;
    hash = Math.imul(hash, 0x01000193);
  };
  for (const item of items) {
    for (let i = 0; i < item.id.length; i++) mix(item.id.charCodeAt(i));
    mix(44);
  }
  return (hash >>> 0).toString(36);
};

const knownQueue = () => {
  const { items, queueRev } = session();
  return items.length ? { rev: queueRev, hash: queueHash(items) } : undefined;
};

// ── The connection's health ─────────────────────────────────────────────────

const setLink = (link: ReturnType<typeof sessionState>['link']) => {
  if (session().link !== link) setSession({ link });
};

const schedulePing = (delay?: number) => {
  if (pinger) clearTimeout(pinger);
  pinger = setTimeout(
    () => void ping(),
    delay ?? (session().link === 'weak' ? PING_WEAK_EVERY_MS : PING_EVERY_MS)
  );
};

/** No answer in time: say so, and check again soon rather than in 20 s. */
const weakLink = () => {
  if (session().live) setLink('weak');
  schedulePing(PING_WEAK_EVERY_MS);
};

const send = async (
  command: Command,
  { quiet = command.type === 'report' }: { quiet?: boolean } = {}
): Promise<Reply> => {
  const generation = connection;
  if (!socket?.connected) {
    if (!quiet) toast("You're offline", { type: 'error' });
    return null;
  }
  try {
    const reply: Reply = await socket
      .timeout(COMMAND_TIMEOUT_MS)
      .emitWithAck('player:cmd', command);
    if (connection !== generation) return null;
    if (!reply?.ok && !quiet) toast(reply?.error || "That didn't work", { type: 'error' });
    return reply;
  } catch {
    if (connection !== generation) return null;
    weakLink();
    if (!quiet) toast("Couldn't reach your devices. Check your connection.", { type: 'error' });
    return null;
  }
};

// ── Following the server ────────────────────────────────────────────────────

const songOf = (playback: Playback | null) =>
  playback?.song ? ensureHttpsForSongUrls(playback.song) : null;

const showQueue = () => {
  const songs = session().items.map((item) => ensureHttpsForSongUrls(item.song));
  usePlayerStore.setState({ playlist: songs, originalPlaylist: songs });
};

const itemIdOf = (songId: string | null) =>
  songId ? session().items.find((item) => item.song.id === songId)?.id : undefined;

const follow = () => {
  const { playback, live } = session();
  if (!live || !playback) return;
  // A delayed acknowledgement must never keep a previous output playing after handoff.
  if (holds > 0 && !(followed.active && playback.active && !isActive())) return;
  const active = isActive();

  // A room has this phone's player. It can't be the one playing your own music meanwhile.
  if (inRoom()) {
    if (active) void send({ type: 'release' });
    followed = { songId: null, jumps: playback.jumps, active: false };
    lead = null;
    return;
  }

  if (lead) {
    // Unchanged since this phone moved on by itself: tell the server instead of going back. Not
    // if its song has left the queue meanwhile; then the server's is all there is.
    if (active && playback.rev === lead.rev && itemIdOf(bridgeNativeState().songId)) {
      return void reportPosition(true);
    }
    lead = null;
  }

  const song = songOf(playback);
  const current = player().currentSong;
  usePlayerStore.setState({
    ...(song?.id !== current?.id ? { currentSong: song } : {}),
    shuffleMode: playback.shuffle,
    repeatMode: playback.repeat,
    autoFetchRecommendations: playback.autoplay,
  });

  if (song && active) {
    const jumped = followed.jumps !== playback.jumps || !followed.active;
    // The native player loops a song by itself (and must not move on) on "repeat one".
    bridgeSetRepeatMode(playback.repeat);
    bridgeFollow(song, positionMsOf(playback) / 1000, playback.timeline.playing, jumped);
  } else {
    // Someone else plays, or nobody does: this phone stays silent.
    if (followed.active || bridgeNativeState().playing) bridgeSilence();
    usePlayerStore.setState({
      isPlaying: playback.timeline.playing && !!playback.active,
      isLoading: false,
    });
  }
  followed = { songId: song?.id ?? null, jumps: playback.jumps, active };
};

const applyPlayback = (playback: Playback) => {
  if (!session().live || !playback) return;
  const held = session().playback;
  if (held && playback.rev < held.rev) return;
  seedClock(playback.serverTime);
  if (
    seekTimer &&
    (held?.itemId !== playback.itemId || held?.active?.deviceId !== playback.active?.deviceId)
  ) {
    clearTimeout(seekTimer);
    seekTimer = null;
    intent = null;
  }
  setSession({ playback });
  if (playback.queueRev > session().queueRev) void resync(playback.queueRev);
  follow();
};

type QueuePart = { rev: number; items?: QueueItem[]; unchanged?: boolean };

const applyQueue = (queue: QueuePart) => {
  // `unchanged`: the server saw this phone already holds it.
  if (
    !session().live ||
    !queue ||
    queue.unchanged ||
    !queue.items ||
    queue.rev < session().queueRev
  )
    return;
  setSession({ items: queue.items, queueRev: queue.rev });
  showQueue();
};

type QueueEdit =
  | { type: 'add'; index: number; items: QueueItem[] }
  | { type: 'remove'; ids: string[] }
  | { type: 'order'; ids: string[] }
  | { type: 'whole' };

const applyEdit = ({ rev, edit }: { rev: number; edit: QueueEdit }) => {
  const { items, queueRev } = session();
  if (!session().live || rev <= queueRev) return;
  // Missed one: only the whole queue is safe now.
  if (rev !== queueRev + 1) return void resync(rev);
  let next = items;
  if (edit.type === 'add') {
    next = [...items.slice(0, edit.index), ...edit.items, ...items.slice(edit.index)];
  } else if (edit.type === 'remove') {
    const gone = new Set(edit.ids);
    next = items.filter((item) => !gone.has(item.id));
  } else if (edit.type === 'order') {
    const byId = new Map(items.map((item) => [item.id, item]));
    next = edit.ids.map((id) => byId.get(id)).filter((item): item is QueueItem => !!item);
    if (next.length !== edit.ids.length) return void resync(rev);
  } else return void resync(rev);
  setSession({ items: next, queueRev: rev });
  showQueue();
};

const applySnapshot = (snapshot: any): boolean => {
  if (!snapshot || snapshot.error) return false;
  applyQueue(snapshot.queue);
  setSession({ devices: snapshot.devices ?? [] });
  applyPlayback(snapshot.playback);
  return true;
};

// Edits may arrive after the server took its snapshot but before that snapshot arrives.
let syncing: { queue: number; playback: number } | null = null;
const resync = async (queue: number, playback = 0) => {
  if (!socket?.connected || !session().live) return;
  if (syncing) {
    syncing.queue = Math.max(syncing.queue, queue);
    syncing.playback = Math.max(syncing.playback, playback);
    return;
  }
  const generation = connection;
  const devices = session().devices;
  const target = { queue, playback };
  syncing = target;
  try {
    const snapshot = await socket
      .timeout(HELLO_TIMEOUT_MS)
      .emitWithAck('player:sync', { queue: knownQueue() });
    if (generation !== connection || !snapshot || snapshot.error) return;
    if (devices !== session().devices) snapshot.devices = session().devices;
    applySnapshot(snapshot);
  } catch {
    if (generation === connection) weakLink();
    return;
  } finally {
    if (syncing === target) syncing = null;
  }
  if (
    (target.queue > queue && target.queue > session().queueRev) ||
    (target.playback > playback && target.playback > (session().playback?.rev ?? 0))
  ) {
    void resync(target.queue, target.playback);
  }
};

const ping = async () => {
  schedulePing();
  if (!socket?.connected || !session().live) return;
  const generation = connection;
  const sentAt = Date.now();
  try {
    const reply = await socket.timeout(COMMAND_TIMEOUT_MS).emitWithAck('player:ping', {});
    if (generation !== connection) return;
    const receivedAt = Date.now();
    addClockSample(sentAt, reply.serverTime, receivedAt);
    if (session().live) setLink(receivedAt - sentAt > SLOW_PING_MS ? 'weak' : 'online');
    schedulePing();
    const { playback, queueRev } = session();
    if (reply.revs && (reply.revs.playback > (playback?.rev ?? 0) || reply.revs.queue > queueRev)) {
      void resync(reply.revs.queue, reply.revs.playback);
    } else if (lead) reportPosition(true);
  } catch {
    if (generation === connection) weakLink();
  }
};

/**
 * Where this phone's player is, if it's the one playing. It names the song the native player
 * has, which is the server's unless this phone moved on without it.
 */
const reportPosition = (force = true) => {
  const { playback } = session();
  if (!isActive() || inRoom() || !playback || holds > 0 || seekTimer) return;
  const native = bridgeNativeState();
  const playing = playbackForSync(native, player().currentSong?.id, player().isPlaying);
  if (playing === null) return;
  const itemId = itemIdOf(native.songId);
  if (!itemId) return;
  const now = Date.now();
  if (!force && now - lastReportAt < REPORT_EVERY_MS) return;
  lastReportAt = now;
  void send({
    type: 'report',
    rev: playback.rev,
    itemId,
    positionMs: Math.round(native.positionSec * 1000),
    playing,
    // On a slow connection this arrives late; the server counts the position from now.
    at: Math.round(serverNow()),
  });
};

// ── Acting at once ──────────────────────────────────────────────────────────

/**
 * Sends a change after making it here: `local` changes this phone's player (returning true) or
 * what a remote shows. Once every change is answered, this phone follows whatever the server
 * settled on, refused or not, except that a player this phone moved itself stays where it is
 * when no answer came: its next report tells the server.
 */
const act = async (command: Command, local?: () => boolean) => {
  const generation = connection;
  holds += 1;
  const rev = session().playback?.rev;
  const movedPlayer = local?.() === true;
  const reply = await send(command, { quiet: movedPlayer });
  if (generation !== connection) return null;
  holds = Math.max(0, holds - 1);
  if (!reply && movedPlayer && isActive()) lead = { rev };
  if (holds > 0) return reply;
  intent = null;
  // Play and pause never move the playhead. Apply a concurrent seek before reporting.
  if (
    reply?.ok &&
    (command.type === 'play' || command.type === 'pause') &&
    followed.jumps !== session().playback?.jumps
  )
    follow();
  else settle(reply);
  return reply;
};

const settle = (reply: Reply) => {
  const { playback } = session();
  // Refused or unanswered: the list shown may be one that was only tried here.
  if (!reply?.ok && session().items.length) showQueue();
  // The server agrees on the song this phone is already playing: don't seek to the spot it
  // worked out, which is off by however long the answer took. The report puts it right.
  if (reply?.ok && playback && isActive() && followed.active) {
    const native = bridgeNativeState();
    if (songOf(playback)?.id === native.songId) {
      followed.jumps = playback.jumps;
      if (native.playing === playback.timeline.playing) reportPosition(true);
    }
  }
  follow();
};

const playingNow = () =>
  intent
    ? intent.playing
    : isActive()
      ? player().isPlaying
      : Boolean(session().playback?.timeline.playing);

const currentPositionMs = () => {
  const { playback } = session();
  if (intent) return intentPositionMs(intent);
  if (isActive()) return Math.round(bridgeNativeState().positionSec * 1000);
  return playback ? Math.round(positionMsOf(playback)) : 0;
};

/** Whether starting something plays it on this phone: no other device is playing and reachable. */
const startsHere = () => {
  const { playback } = session();
  return isActive() || !playback?.active || playback.activeOnline === false;
};

/**
 * This phone plays `song` from `positionMs` now. Returns true: its player moved. The native
 * player loads from the store's list, so the song (and the list it's from) goes there first.
 */
const moveHere = (song: Song, positionMs: number, playing: boolean, list?: Song[]) => {
  if (inRoom()) return false;
  const songs = list ?? (player().playlist.some((entry) => entry.id === song.id) ? null : [song]);
  if (songs) usePlayerStore.setState({ playlist: songs, originalPlaylist: songs });
  bridgeFollow(song, positionMs / 1000, playing, true);
  followed = { ...followed, songId: song.id, active: true };
  return true;
};

/** A remote shows the change it asked for straight away. */
const showChange = (song: Song | null, positionMs: number, playing: boolean) => {
  intent = { playing, positionMs, at: Date.now() };
  usePlayerStore.setState({ ...(song ? { currentSong: song } : {}), isPlaying: playing });
  return false;
};

/** Plays a song here if it starts here, or shows it starting on the device that plays. */
const startSong = (song: Song, list?: Song[], positionMs = 0) =>
  startsHere() ? moveHere(song, positionMs, true, list) : showChange(song, positionMs, true);

type Move = { song: Song; positionMs: number; playing: boolean };

/**
 * Where next, previous or a song ending leads, worked out as the server does it (`next`,
 * `previous` and `ended` in server/src/socket/player/session.ts).
 */
const predict = (type: 'next' | 'previous' | 'ended'): Move | null => {
  const { playback, items } = session();
  const index = items.findIndex((item) => item.id === playback?.itemId);
  if (!playback || index === -1) return null;
  const songAt = (i: number) =>
    ensureHttpsForSongUrls(items[(i + items.length) % items.length].song);
  const playing = playingNow();
  if (type === 'next') return { song: songAt(index + 1), positionMs: 0, playing };
  if (type === 'previous') {
    if (currentPositionMs() > RESTART_THRESHOLD_MS || items.length === 1) {
      return { song: songAt(index), positionMs: 0, playing };
    }
    return { song: songAt(index - 1), positionMs: 0, playing };
  }
  if (playback.repeat === 'one') return { song: songAt(index), positionMs: 0, playing: true };
  if (items[index + 1]) return { song: songAt(index + 1), positionMs: 0, playing: true };
  if (playback.repeat === 'all') return { song: songAt(0), positionMs: 0, playing: true };
  return { song: songAt(index), positionMs: 0, playing: false };
};

const showMove = (move: Move | null) => {
  if (!move) return false;
  return isActive()
    ? moveHere(move.song, move.positionMs, move.playing)
    : showChange(move.song, move.positionMs, move.playing);
};

// What the native player did by itself.
setBridgeSync({
  ownsAudio: () => !session().live || inRoom() || ownsAudio(),
  /**
   * It moved to another song: a notification button, a song ending, or a move this module made.
   * The report names it; until the server has it, this phone's song is the one that counts.
   */
  moved: (songId) => {
    const { playback } = session();
    if (!isActive() || inRoom() || !playback) return;
    followed = { ...followed, songId, active: true };
    if (songId === playback.song?.id || !itemIdOf(songId)) return;
    lead = { rev: playback.rev };
    reportPosition(true);
  },
  /** The native queue ran out: the server decides what's next, and this phone goes there now. */
  ended: () => {
    if (!isActive() || inRoom()) return false;
    setPlayEndReason('completed');
    const itemId = session().playback?.itemId;
    void act({ type: 'ended', itemId }, () => showMove(predict('ended')));
    return true;
  },
  changed: () => reportPosition(true),
  progress: () => reportPosition(false),
});

// ── What the player is asked to do ──────────────────────────────────────────

const loadSongs = (songs: Song[], startIndex: number, extra: Record<string, unknown> = {}) =>
  send({ type: 'load', songs, startIndex: Math.max(0, startIndex), ...extra });

/**
 * Screens give the player a list and then say which song to play, one call after the other.
 * The list is held until the end of that same task, so both go to the server as one `load`.
 */
const setPlaylist = (songs: Song[]) => {
  const items = session().items;
  const known = new Map(items.map((item) => [item.song.id, item.id]));
  const allKnown = songs.length > 0 && songs.every((song) => known.has(song.id));

  if (allKnown && songs.length === items.length) {
    usePlayerStore.setState({ playlist: songs });
    void send({ type: 'reorder', itemIds: songs.map((song) => known.get(song.id)) });
    return;
  }
  if (allKnown && songs.length < items.length) {
    const kept = new Set(songs.map((song) => song.id));
    usePlayerStore.setState({ playlist: songs });
    void send({
      type: 'remove',
      itemIds: items.filter((item) => !kept.has(item.song.id)).map((item) => item.id),
    });
    return;
  }

  pending = songs;
  queueMicrotask(() => {
    if (pending !== songs) return;
    pending = null;
    const index = songs.findIndex((song) => song.id === player().currentSong?.id);
    void loadSongs(songs, index, {
      positionMs: index === -1 ? 0 : currentPositionMs(),
      playing: index !== -1 && playingNow(),
    });
  });
};

const playSong = (song: Song, positionMs = 0) => {
  const list = pending;
  pending = null;
  if (list) {
    const index = list.findIndex((entry) => entry.id === song.id);
    void act({ type: 'load', songs: list, startIndex: Math.max(0, index), positionMs }, () =>
      startSong(song, list, positionMs)
    );
    return;
  }
  const itemId = itemIdOf(song.id);
  if (itemId)
    void act({ type: 'play-item', itemId, positionMs }, () =>
      startSong(song, undefined, positionMs)
    );
  else
    void act({ type: 'load', songs: [song], startIndex: 0, positionMs }, () =>
      startSong(song, undefined, positionMs)
    );
};

const removeSongs = (songIds: string[]) => {
  const itemIds = songIds.map(itemIdOf).filter(Boolean);
  if (itemIds.length) void send({ type: 'remove', itemIds });
};

// Voice needs the same prediction as the player and the acknowledgement for this dispatch.
export async function sharedControl(action: 'pause' | 'resume' | 'previous' | 'next') {
  const before = session().playback;
  if (!before?.song || !session().live) return null;
  const device = before.active?.deviceId;
  const skip = action === 'next' || action === 'previous';
  const move = skip ? predict(action) : null;
  if (skip && !move) return null;
  if (skip) setPlayEndReason(action);
  const reply = skip
    ? await act({ type: action, itemId: before.itemId }, () => showMove(move))
    : await act({ type: action === 'resume' ? 'play' : 'pause' }, () => {
        const playing = action === 'resume';
        if (isActive() && bridgeSetPlaying(playing)) return true;
        return showChange(null, currentPositionMs(), playing);
      });
  if (!reply?.ok) return null;
  return {
    targetId: move?.song.id,
    playing: move?.playing,
    restart: !!move && move.song.id === before.song.id,
    current: () => {
      const now = session().playback;
      return (
        session().live &&
        now?.active?.deviceId === device &&
        (!skip || (!!now && now.rev > before.rev && now.song?.id === move?.song.id))
      );
    },
  };
}

const routes: Record<string, (...args: any[]) => unknown> = {
  playSong,
  setPlaylist,
  playPause: () => {
    const next = !playingNow();
    // The phone playing pauses or plays right away; a remote shows it right away.
    void act({ type: next ? 'play' : 'pause' }, () => {
      if (isActive() && bridgeSetPlaying(next)) return true;
      return showChange(null, currentPositionMs(), next);
    });
  },
  next: (isAutoPlay?: boolean) => {
    const { playback } = session();
    if (isAutoPlay === true) {
      if (isActive()) {
        void act({ type: 'ended', itemId: playback?.itemId }, () => showMove(predict('ended')));
      }
      return;
    }
    setPlayEndReason('next');
    void act({ type: 'next', itemId: playback?.itemId }, () => showMove(predict('next')));
  },
  previous: () => {
    setPlayEndReason('previous');
    void act({ type: 'previous' }, () => showMove(predict('previous')));
  },
  seek: (seconds: number) => {
    if (isActive()) bridgeSeek(seconds);
    else intent = { playing: playingNow(), positionMs: seconds * 1000, at: Date.now() };
    if (seekTimer) clearTimeout(seekTimer);
    // Dragging seeks many times a second; the server needs only where it stops.
    const { itemId, active: output } = session().playback ?? {};
    seekTimer = setTimeout(() => {
      seekTimer = null;
      if (!itemId || !session().live || inRoom()) return;
      void act(
        {
          type: 'seek',
          itemId,
          deviceId: output?.deviceId,
          positionMs: Math.round(seconds * 1000),
        },
        () => isActive()
      );
    }, SEEK_SEND_DELAY_MS);
  },
  addToQueue: (songs: Song | Song[]) => {
    const list = (Array.isArray(songs) ? songs : [songs]).filter(Boolean);
    if (list.length) void send({ type: 'add', songs: list });
  },
  // The server moves nothing that's queued already; a song from a chat usually isn't.
  playNext: (song: Song) => {
    if (song) void send({ type: 'add', songs: [song], next: true });
  },
  addRecommendations: (songs: Song[], forSongId: string) => {
    const itemId = itemIdOf(forSongId);
    // Only the device playing picks songs, for the song it's playing.
    if (!isActive() || !itemId || itemId !== session().playback?.itemId) return;
    void send({ type: 'add', autoplay: true, basedOn: itemId, songs }, { quiet: true });
  },
  removeFromQueue: (songId: string) => removeSongs([songId]),
  removeFromQueueBelow: (songId: string) => {
    const items = session().items;
    const index = items.findIndex((item) => item.song.id === songId);
    if (index !== -1) removeSongs(items.slice(index + 1).map((item) => item.song.id));
  },
  reorder: (songs: Song[]) => setPlaylist(songs),
  clearQueue: () => void send({ type: 'clear' }),
  replaceQueue: (songs: Song[], keepCurrentSong?: boolean) => {
    const current = player().currentSong;
    if (keepCurrentSong && current) {
      void loadSongs([current, ...songs.filter((song) => song.id !== current.id)], 0, {
        positionMs: currentPositionMs(),
        playing: playingNow(),
      });
    } else void loadSongs(songs, 0, { playing: false });
  },
  toggleShuffle: () => void send({ type: 'shuffle', enabled: !session().playback?.shuffle }),
  toggleRepeat: () => {
    const modes: RepeatMode[] = ['off', 'all', 'one'];
    const now = session().playback?.repeat ?? 'off';
    void send({ type: 'repeat', mode: modes[(modes.indexOf(now) + 1) % modes.length] });
  },
  setAutoplay: (enabled: boolean) => void send({ type: 'autoplay', enabled: Boolean(enabled) }),
  /** Stopped from the notification, or a room took the player: nothing plays here any more. */
  stop: () => {
    if (!isActive()) return;
    bridgeSilence();
    void send({ type: 'release' });
  },
};

const route = (action: string, ...args: unknown[]) => {
  if (!session().live || !socket?.connected || inRoom() || !routes[action]) return false;
  routes[action](...args);
  return true;
};

/** The seek bar: shared when live, the native player's own otherwise. */
export const seekPlayer = (seconds: number) => {
  if (!route('seek', seconds)) bridgeSeek(seconds);
};

/** Where the playing device is, while that's another one; null when this phone plays. */
export const remoteProgress = () => {
  const { playback } = session();
  // In a room the native player is the room's, whatever your own music is doing elsewhere.
  if (!remoteDeviceOf(session()) || !playback || inRoom()) return null;
  const duration = Number(playback.song?.duration) || 0;
  const position = (intent ? intentPositionMs(intent) : positionMsOf(playback)) / 1000;
  return {
    position: duration > 0 ? Math.min(position, duration) : position,
    duration,
    buffered: 0,
  };
};

/** Your music went into a room on this phone: another of your devices playing it stops. */
export const pauseRemotePlayback = () => {
  if (remoteDeviceOf(session()) && playingNow()) void send({ type: 'pause' });
};

// ── Devices ─────────────────────────────────────────────────────────────────

export function localVolume() {
  try {
    return TrackPlayer.getVolume();
  } catch {
    return undefined;
  }
}

// The native player survives socket reconnects, including while muted.
let beforeMute: number | undefined;
function applyVolume(volume: number) {
  try {
    const previous = localVolume();
    TrackPlayer.setVolume(volume);
    const applied = localVolume();
    if (applied === 0 && previous) beforeMute = previous;
    return applied;
  } catch {
    return undefined;
  }
}

export async function changeDeviceVolume(deviceId: string | null, volume: number) {
  if (!Number.isFinite(volume) || volume < 0 || volume > 1 || inRoom()) return;
  if (deviceId !== session().deviceId) {
    if (remoteDeviceOf(session())?.deviceId === deviceId)
      await send({ type: 'volume', deviceId, volume });
    return;
  }
  if (remoteDeviceOf(session())) return;
  const applied = applyVolume(volume);
  if (applied === undefined) return toast("Couldn't change volume", { type: 'error' });
  setSession({
    devices: session().devices.map((d) =>
      d.deviceId === deviceId ? { ...d, volume: applied } : d
    ),
  });
  if (socket?.connected) socket.emit('player:volume-state', applied);
}

/** "Play here" or "play there". Starts playing if it was paused and you chose this phone. */
export const transferTo = (deviceId: string, options?: { resume?: boolean; quiet?: boolean }) =>
  send(
    { type: 'transfer', deviceId, playing: options?.resume ?? deviceId === session().deviceId },
    { quiet: options?.quiet }
  );

// ── The connection ──────────────────────────────────────────────────────────

/** What this phone played while offline, to take back if nothing happened elsewhere meanwhile. */
const resumeOf = () => {
  const { playback } = session();
  const native = bridgeNativeState();
  if (!playback || !isMe(playback.active) || !native.songId || inRoom()) return undefined;
  return {
    rev: playback.rev,
    songId: native.songId,
    positionMs: Math.round(native.positionSec * 1000),
    playing: native.songId === player().currentSong?.id ? player().isPlaying : native.playing,
  };
};

/** The first device to connect brings what it had queued before this existed. */
const seedFromLocal = () => {
  const { playlist, currentSong } = player();
  if (!playlist.length || !currentSong) return;
  const index = playlist.findIndex((song) => song.id === currentSong.id);
  const native = bridgeNativeState();
  const positionSec = native.songId === currentSong.id ? native.positionSec : 0;
  void loadSongs(playlist, index, {
    seed: true,
    positionMs: Math.round(positionSec * 1000),
    playing: false,
  });
};

type LocalList = { playlist: Song[]; currentSong: Song | null };

const sameSongs = (songs: Song[], items: QueueItem[]) =>
  songs.length === items.length && songs.every((song, i) => song.id === items[i].song.id);

/**
 * This phone kept playing while offline and nothing happened elsewhere meanwhile, but its list
 * did change: a song chosen that the queue doesn't have, or songs queued. It sends that list,
 * rather than dropping what you did offline.
 */
const offlineListOf = (snapshot: any, list: LocalList, heldQueueRev: number) => {
  const { playlist, currentSong } = list;
  if (!currentSong || !playlist.some((song) => song.id === currentSong.id)) return null;
  if (snapshot.resumed === 'missing') return list;
  if (snapshot.resumed !== 'taken' || snapshot.queue?.rev !== heldQueueRev) return null;
  const items: QueueItem[] = snapshot.queue.unchanged
    ? session().items
    : (snapshot.queue.items ?? []);
  return sameSongs(playlist, items) ? null : list;
};

const hello = async () => {
  if (helloTimer) clearTimeout(helloTimer);
  if (!socket?.connected || joining) return;
  const generation = connection;
  joining = true;
  setSession({ sync: { state: 'syncing', at: Date.now() } });
  const deviceId = await getDeviceId();
  if (connection !== generation) return;
  if (!socket?.connected) return goOffline();
  const heldQueueRev = session().queueRev;
  // Before the answer replaces it with the server's.
  const { playlist, currentSong } = player();
  try {
    const snapshot = await socket.timeout(HELLO_TIMEOUT_MS).emitWithAck('player:hello', {
      deviceId,
      volume: localVolume(),
      beforeMute,
      resume: resumeOf(),
      queue: knownQueue(),
    });
    if (connection !== generation) return;
    if (!snapshot || snapshot.error) {
      throw new Error('Player session unavailable');
    }
    // A restored server may have older revisions. Hello is authoritative for this connection.
    if (
      (session().playback?.rev ?? 0) > snapshot.playback.rev ||
      session().queueRev > snapshot.queue.rev
    ) {
      setSession({ playback: null, queueRev: snapshot.queue.unchanged ? session().queueRev : 0 });
    }
    setSession({ deviceId, live: true, link: 'online', lostRemote: null });
    lead = null;
    const empty = snapshot.queue?.rev === 1 && snapshot.queue?.items?.length === 0;
    if (empty) seedFromLocal();
    const offline = offlineListOf(snapshot, { playlist, currentSong }, heldQueueRev);
    // Held, so following the server's older list doesn't stop the song this phone is playing.
    if (offline) holds += 1;
    applySnapshot(snapshot);

    setSession({ sync: { state: 'synced', at: session().sync.at } });
    if (offline?.currentSong) {
      const current = offline.currentSong;
      const index = offline.playlist.findIndex((song) => song.id === current.id);
      const native = bridgeNativeState();
      await loadSongs(offline.playlist, index, {
        positionMs: native.songId === current.id ? Math.round(native.positionSec * 1000) : 0,
        playing: native.songId === player().currentSong?.id ? player().isPlaying : native.playing,
      });
      if (connection !== generation) return;
      holds = Math.max(0, holds - 1);
      settle({ ok: true });
    }
    void ping();
  } catch {
    if (connection !== generation) return;
    // Still connected but no answer: try again. Until then the player works on its own.
    setSession({ sync: { state: 'idle', at: session().sync.at } });
    weakLink();
    helloTimer = setTimeout(() => void hello(), HELLO_RETRY_MS);
  } finally {
    if (connection === generation) joining = false;
  }
};

const goOffline = () => {
  resetConnection();
  const { live, lostRemote } = session();
  const remote = remoteDeviceOf(session());
  // Offline twice over (the network, then the socket): the first knew which device it was.
  setSession({ live: false, devices: [], link: 'offline', lostRemote: live ? remote : lostRemote });
  // This phone plays on its own now; it isn't showing another device's music any more.
  if (remote && !inRoom()) {
    usePlayerStore.setState({ isPlaying: bridgeNativeState().playing, isLoading: false });
  }
  intent = null;
};

/**
 * Signing out: this phone leaves your shared player at once, before the slow part. It tells the
 * server it no longer plays, so your other devices don't show it playing, and stops following
 * it, so nothing heard while signing out can start the music again.
 */
export const leavePlayer = () => {
  if (isActive() && !inRoom()) void send({ type: 'release' }, { quiet: true });
  resetConnection();
  setSession({ live: false, devices: [], link: null, lostRemote: null });
};

/** Called once the signed-in socket exists. Returns a function that undoes it. */
export const bindPlayerSocket = (newSocket: Socket) => {
  socket = newSocket;
  const handlers: Record<string, (...args: any[]) => void> = {
    connect: () => void hello(),
    disconnect: goOffline,
    connect_error: () => {
      if (!session().live) setLink('offline');
    },
    'player:playback': applyPlayback,
    'player:queue': applyQueue,
    'player:queue-edit': applyEdit,
    'player:volume': (
      { deviceId, volume }: { deviceId: string; volume: number },
      ack: (value: number | null) => void
    ) => {
      if (
        !isActive() ||
        inRoom() ||
        session().deviceId !== deviceId ||
        !Number.isFinite(volume) ||
        volume < 0 ||
        volume > 1
      )
        return ack(null);
      ack(applyVolume(volume) ?? null);
    },
    'player:devices': ({ devices }: { devices?: [] }) => setSession({ devices: devices ?? [] }),
  };
  Object.entries(handlers).forEach(([event, handler]) => newSocket.on(event, handler));
  if (newSocket.connected) void hello();
  setPlayerRouter(route);
  setIsRemote(() => !!remoteDeviceOf(session()));
  schedulePing();

  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') void ping();
  });
  // Android knows the network went before the socket does: stop waiting on it, and when it's
  // back, connect straight away rather than at the end of the socket's back-off.
  let wasConnected = true;
  const network = addNetworkStateListener(({ isConnected }) => {
    if (isConnected === false) {
      wasConnected = false;
      if (session().live || joining) goOffline();
      return;
    }
    if (isConnected && !wasConnected) {
      wasConnected = true;
      if (newSocket.connected) void hello();
      else newSocket.connect();
    }
  });
  // Leaving a room gives the player back: catch up with your own music.
  const unsubscribeMode = usePlayerStore.subscribe((state, previous) => {
    if (state.activePlayerMode !== previous.activePlayerMode) follow();
  });

  return () => {
    Object.entries(handlers).forEach(([event, handler]) => newSocket.off(event, handler));
    appState.remove();
    network.remove();
    unsubscribeMode();
    setPlayerRouter(null);
    setIsRemote(null);
    resetConnection();
    socket = null;
    followed = { songId: null, jumps: null, active: false };
    setSession({
      live: false,
      playback: null,
      items: [],
      queueRev: 0,
      devices: [],
      sync: { state: 'idle', at: 0 },
      link: null,
      lostRemote: null,
    });
  };
};

// Voice edits need the acknowledgement. The normal button handlers are fire-and-forget.
export async function editSharedQueue(
  command:
    | { type: 'add'; songs: Song[]; next: boolean }
    | { type: 'remove' | 'reorder'; itemIds: string[] }
) {
  if (!session().live || inRoom()) throw new Error('The player changed. Check your queue.');
  const reply = await send(command, { quiet: true });
  if (!reply) throw new Error('No reply from the player. Check your queue before trying again.');
  if (!reply.ok) throw new Error(reply.error || 'Couldn’t update the queue.');
  if (command.type === 'add' && command.songs.length === 1 && reply.added !== 1)
    throw new Error('The queue changed. Check the song before trying again.');
}

export async function playSharedPlaylist(
  songs: Song[],
  deviceId?: string,
  options: { fixedQueue?: boolean; startIndex?: number } = {}
) {
  if (!session().live || inRoom()) throw new Error('Reconnect to your player first.');
  const reply = await send(
    { type: deviceId ? 'load-on-device' : 'load', songs, deviceId, ...options },
    { quiet: true }
  );
  if (!reply?.ok)
    throw new Error(reply?.error || 'Couldn’t confirm the playlist. Check your player.');
}

export async function remoteSleep(minutes: number, deviceId: string) {
  const state = session();
  if (inRoom() || remoteDeviceOf(state)?.deviceId !== deviceId || !state.playback?.activeOnline)
    return false;
  const result = await send(
    { type: 'sleep', deviceId, itemId: state.playback.itemId, minutes },
    { quiet: true }
  );
  return result?.ok === true;
}
