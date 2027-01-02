import { toast } from 'sonner';
import { ensureHttpsForDownloadUrls } from '@/Pages/Music/Common';
import { getAudioElement, setPlayerRouter, usePlayerStore } from '@/stores/playerStore';
import { recordPlayEnd, setPlayEndReason } from '@/stores/playEvents';
import { remoteDeviceOf, sessionState, usePlayerSessionStore } from '@/stores/playerSessionStore';
import { getDeviceId } from '@/stores/groupMusic/deviceId';
import { addClockSample, seedClock, serverNow } from '@/stores/groupMusic/roomClock';

/*
 * Your player, shared with your other devices through the server (protocol in
 * server/src/socket/player/handlers.ts). The server owns the queue and which device plays; that
 * device's audio is the clock, and it says where it is. Every other device is a remote.
 *
 * While live, what the player store is asked to do (play, skip, add to the queue) goes to the
 * server as a command, and `follow` makes this tab do what the server then says. A change you
 * make shows at once, though, without waiting for the server (see `act`): on a slow connection
 * that wait was the whole delay. Offline, the player works on its own as before, and on
 * reconnecting a tab that kept playing takes back what it played if nothing changed elsewhere
 * meanwhile, songs it was given offline included.
 *
 * The app has the same logic in app/lib/player.ts: change them together.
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
/** A seek on another device moves this one only if it's this far off. */
const SEEK_THRESHOLD_MS = 120;
const SEEK_SEND_DELAY_MS = 80;
/** Past this far into a song, "previous" restarts it (as in server/src/socket/player/session.ts). */
const RESTART_THRESHOLD_MS = 3000;

let socket = null;
let pending = null;
let followed = { songId: null, jumps: null, active: false };
let ticker = null;
let pinger = null;
let reporter = null;
let seekTimer = null;
let helloTimer = null;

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
 * from `at` (this device's clock).
 */
let intent = null;
/**
 * This tab moved its own audio and the server never answered. While the server's playback is
 * still the revision it was then, this tab's audio is the truth, and its reports say so.
 */
let lead = null;

const session = sessionState;
const setSession = (patch) => usePlayerSessionStore.setState(patch);
const player = () => usePlayerStore.getState();

const isMe = (device) => device?.deviceId === session().deviceId;
const isActive = () => session().live && isMe(session().playback?.active);

/** Whether this tab's audio is its own: not while another device is the one playing. */
export const ownsAudio = () => !remoteDeviceOf(session());

const positionMsOf = (playback) => {
  const { playing, positionMs, anchorAt } = playback.timeline;
  return playing ? positionMs + Math.max(0, serverNow() - anchorAt) : positionMs;
};

const intentPositionMs = () =>
  intent.positionMs + (intent.playing ? Math.max(0, Date.now() - intent.at) : 0);

/** Same as `queueHash` in server/src/socket/player/session.ts. */
export const queueHash = (items) => {
  let hash = 0x811c9dc5;
  const mix = (code) => {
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

const setLink = (link) => {
  if (session().link !== link) setSession({ link });
};

const schedulePing = (delay) => {
  clearTimeout(pinger);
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

const send = async (command, { quiet = command.type === 'report' } = {}) => {
  const generation = connection;
  if (!socket?.connected) {
    if (!quiet) toast.error("You're offline");
    return null;
  }
  try {
    const reply = await socket.timeout(COMMAND_TIMEOUT_MS).emitWithAck('player:cmd', command);
    if (connection !== generation) return null;
    if (!reply?.ok && !quiet) toast.error(reply?.error || "That didn't work");
    return reply;
  } catch {
    if (connection !== generation) return null;
    weakLink();
    if (!quiet) toast.error("Couldn't reach your devices. Check your connection.");
    return null;
  }
};

// ── Following the server ────────────────────────────────────────────────────

const songOf = (playback) => (playback?.song ? ensureHttpsForDownloadUrls(playback.song) : null);

const showQueue = () => {
  const songs = session().items.map((item) => ensureHttpsForDownloadUrls(item.song));
  usePlayerStore.setState({ playlist: songs, originalPlaylist: songs });
};

const askToTap = (error) => {
  if (isActive() && error?.name === 'NotAllowedError') {
    setSession({ needsTap: true });
    // Remotes shouldn't show it playing when it isn't.
    void send({ type: 'pause' });
  }
};

/** This tab plays: make the audio match the server. */
const followAsActive = (playback, song) => {
  const audio = getAudioElement();
  if (!audio) return;
  const positionMs = positionMsOf(playback);
  const playing = playback.timeline.playing;
  const fresh = followed.songId !== song.id || !followed.active;

  if (fresh) {
    player()
      .startAudio(song, {
        positionSec: positionMs / 1000,
        play: playing,
        newPlay: positionMs < 1000,
      })
      .catch(askToTap);
    return;
  }
  if (
    followed.jumps !== playback.jumps &&
    Math.abs(audio.currentTime * 1000 - positionMs) > SEEK_THRESHOLD_MS
  ) {
    audio.currentTime = positionMs / 1000;
  }
  if (playing && audio.paused) audio.play().catch(askToTap);
  if (!playing && !audio.paused) audio.pause();
};

/** Another device plays: keep quiet and show its progress. */
const followAsRemote = (playback, song) => {
  const audio = getAudioElement();
  if (followed.active) recordPlayEnd('closed');
  if (audio && !audio.paused) audio.pause();
  setSession({ needsTap: false });
  usePlayerStore.setState({
    isPlaying: playback.timeline.playing,
    isLoading: false,
    currentTime: positionMsOf(playback) / 1000,
    duration: Number(song?.duration) || 0,
  });
};

const follow = () => {
  const { playback, live } = session();
  if (!live || !playback) return;
  // A delayed acknowledgement must never keep a previous output playing after handoff.
  if (holds > 0 && !(followed.active && playback.active && !isActive())) return;
  if (lead) {
    // Unchanged since this tab moved on by itself: tell the server instead of going back. Not
    // if its song has left the queue meanwhile; then the server's is all there is.
    if (isActive() && playback.rev === lead.rev && itemIdOf(followed.songId)) {
      return void reportPosition();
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

  const active = isActive();
  if (song && active) followAsActive(playback, song);
  else if (song && playback.active) followAsRemote(playback, song);
  else {
    // Nobody is playing. If this tab was, it stops; either way it gets the song ready, so that
    // pressing play here can start it inside the click, as browsers want.
    const audio = getAudioElement();
    if (followed.active && audio && !audio.paused) audio.pause();
    if (song && followed.songId !== song.id) {
      player()
        .startAudio(song, { positionSec: positionMsOf(playback) / 1000, play: false })
        .catch(() => {});
    }
    usePlayerStore.setState({ isPlaying: false, currentTime: positionMsOf(playback) / 1000 });
  }
  followed = { songId: song?.id ?? null, jumps: playback.jumps, active };
};

const applyPlayback = (playback) => {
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

const applyQueue = (queue) => {
  // `unchanged`: the server saw this tab already holds it.
  if (!session().live || !queue || queue.unchanged || queue.rev < session().queueRev) return;
  setSession({ items: queue.items, queueRev: queue.rev });
  showQueue();
};

const applyEdit = ({ rev, edit }) => {
  const { items, queueRev } = session();
  if (!session().live || rev <= queueRev) return;
  // Missed one: only the whole queue is safe now.
  if (rev !== queueRev + 1) return void resync(rev);
  let next = items;
  if (edit.type === 'add')
    next = [...items.slice(0, edit.index), ...edit.items, ...items.slice(edit.index)];
  else if (edit.type === 'remove') {
    const gone = new Set(edit.ids);
    next = items.filter((item) => !gone.has(item.id));
  } else if (edit.type === 'order') {
    const byId = new Map(items.map((item) => [item.id, item]));
    next = edit.ids.map((id) => byId.get(id)).filter(Boolean);
    if (next.length !== edit.ids.length) return void resync(rev);
  } else return void resync(rev);
  setSession({ items: next, queueRev: rev });
  showQueue();
};

const applySnapshot = (snapshot) => {
  if (!snapshot || snapshot.error) return false;
  applyQueue(snapshot.queue);
  setSession({ devices: snapshot.devices ?? [] });
  applyPlayback(snapshot.playback);
  return true;
};

// Edits may arrive after the server took its snapshot but before that snapshot arrives.
let syncing = null;
const resync = async (queue, playback = 0) => {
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
    } else if (lead) reportPosition();
  } catch {
    if (generation === connection) weakLink();
  }
};

/** Remotes move their progress bar from the server's clock; no updates are needed for it. */
const tick = () => {
  const { playback } = session();
  if (!remoteDeviceOf(session()) || !playback) return;
  const duration = Number(playback.song?.duration) || Infinity;
  if (intent) {
    usePlayerStore.setState({ currentTime: Math.min(intentPositionMs() / 1000, duration) });
    return;
  }
  if (!playback.timeline.playing || holds > 0) return;
  usePlayerStore.setState({ currentTime: Math.min(positionMsOf(playback) / 1000, duration) });
};

const itemIdOf = (songId) => session().items.find((item) => item.song.id === songId)?.id;

/**
 * Where this tab's audio is, if it's the one playing. Called on play, pause and seek too. It
 * names the song the audio has, which is the server's unless this tab moved on without it.
 */
export const reportPosition = () => {
  const { playback } = session();
  const audio = getAudioElement();
  if (
    holds ||
    seekTimer ||
    !isActive() ||
    !audio ||
    !playback ||
    !followed.active ||
    !followed.songId
  )
    return;
  const itemId = itemIdOf(followed.songId);
  if (!itemId) return;
  void send({
    type: 'report',
    rev: playback.rev,
    itemId,
    positionMs: Math.round(audio.currentTime * 1000),
    playing: !audio.paused,
    // On a slow connection this arrives late; the server counts the position from now.
    at: Math.round(serverNow()),
  });
};

// ── Acting at once ──────────────────────────────────────────────────────────

/**
 * Sends a change after making it here: `local` changes this tab's audio (returning true) or what
 * a remote shows. Once every change is answered, this tab follows whatever the server settled
 * on, refused or not, except that audio this tab moved itself stays where it is when no answer
 * came: its next report tells the server.
 */
const act = async (command, local) => {
  const generation = connection;
  holds += 1;
  const rev = session().playback?.rev;
  const movedAudio = local?.() === true;
  const reply = await send(command, { quiet: movedAudio });
  if (generation !== connection) return null;
  holds = Math.max(0, holds - 1);
  if (!reply && movedAudio && isActive()) lead = { rev };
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

const settle = (reply) => {
  const { playback } = session();
  // Refused or unanswered: the list shown may be one that was only tried here.
  if (!reply?.ok && session().items.length) showQueue();
  // The server agrees on the song this tab is already playing: don't seek to the spot it
  // worked out, which is off by however long the answer took. The report puts it right.
  if (reply?.ok && playback && isActive() && followed.active) {
    if (songOf(playback)?.id === followed.songId) {
      followed.jumps = playback.jumps;
      reportPosition();
    }
  }
  follow();
};

const playingHere = () => {
  const audio = getAudioElement();
  return Boolean(audio && !audio.paused);
};

const playingNow = () =>
  intent
    ? intent.playing
    : isActive()
      ? playingHere()
      : Boolean(session().playback?.timeline.playing);

const currentPositionMs = () => {
  const { playback } = session();
  if (intent) return intentPositionMs();
  if (isActive()) return Math.round((getAudioElement()?.currentTime ?? 0) * 1000);
  return playback ? Math.round(positionMsOf(playback)) : 0;
};

/** Whether starting something plays it on this tab: no other device is playing and reachable. */
const startsHere = () => {
  const { playback } = session();
  return isActive() || !playback?.active || playback.activeOnline === false;
};

/** This tab plays `song` from `positionMs` now. Returns true: its audio moved. */
const moveHere = (song, positionMs, playing) => {
  const audio = getAudioElement();
  if (!audio || !song) return false;
  if (followed.active && followed.songId === song.id) {
    audio.currentTime = positionMs / 1000;
    if (playing && audio.paused) audio.play().catch(askToTap);
    if (!playing && !audio.paused) audio.pause();
  } else {
    usePlayerStore.setState({ currentSong: song });
    player()
      .startAudio(song, {
        positionSec: positionMs / 1000,
        play: playing,
        newPlay: positionMs < 1000,
      })
      .catch(askToTap);
  }
  followed = { ...followed, songId: song.id, active: true };
  setSession({ needsTap: false });
  return true;
};

/** A remote shows the change it asked for straight away. */
const showChange = (song, positionMs, playing) => {
  intent = { playing, positionMs, at: Date.now() };
  usePlayerStore.setState({
    ...(song ? { currentSong: song, duration: Number(song.duration) || 0 } : {}),
    isPlaying: playing,
    currentTime: positionMs / 1000,
  });
  return false;
};

/** Plays a song here if it starts here, or shows it starting on the device that plays. */
const startSong = (song, positionMs = 0, playing = true) =>
  startsHere() ? moveHere(song, positionMs, playing) : showChange(song, positionMs, playing);

/**
 * Where next, previous or a song ending leads, worked out as the server does it (`next`,
 * `previous` and `ended` in server/src/socket/player/session.ts).
 */
const predict = (type) => {
  const { playback, items } = session();
  const index = items.findIndex((item) => item.id === playback?.itemId);
  if (index === -1) return null;
  const songAt = (i) => ensureHttpsForDownloadUrls(items[(i + items.length) % items.length].song);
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

const showMove = (move) => {
  if (!move) return false;
  return isActive()
    ? moveHere(move.song, move.positionMs, move.playing)
    : showChange(move.song, move.positionMs, move.playing);
};

// ── What the player is asked to do ──────────────────────────────────────────

/** Plays a list: one that `setPlaylist` was just given, or the song on its own. */
const loadSongs = (songs, startIndex, extra = {}) =>
  send({ type: 'load', songs, startIndex: Math.max(0, startIndex), ...extra });

/**
 * Pages give the player a list and then say which song to play, one call after the other. The
 * list is held until the end of that same task, so both go to the server as one `load`.
 */
const setPlaylist = (songs) => {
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

const playSong = (song, positionMs = 0) => {
  const list = pending;
  pending = null;
  if (list) {
    const index = list.findIndex((entry) => entry.id === song.id);
    void act({ type: 'load', songs: list, startIndex: Math.max(0, index), positionMs }, () =>
      startSong(song, positionMs)
    );
    return;
  }
  const itemId = itemIdOf(song.id);
  if (itemId)
    void act({ type: 'play-item', itemId, positionMs }, () => startSong(song, positionMs));
  else
    void act({ type: 'load', songs: [song], startIndex: 0, positionMs }, () =>
      startSong(song, positionMs)
    );
};

const playPause = () => {
  const audio = getAudioElement();
  const next = !playingNow();
  void act({ type: next ? 'play' : 'pause' }, () => {
    // Straight away on this tab, inside the click, which is what lets a browser start sound.
    if (ownsAudio() && audio?.src) {
      if (next) audio.play().catch(() => {});
      else audio.pause();
      setSession({ needsTap: false });
      return isActive();
    }
    return showChange(null, currentPositionMs(), next);
  });
};

const routes = {
  // The audio follows the server instead (see `follow`).
  loadCurrent: () => true,
  playSong,
  setPlaylist,
  playPause,
  next: (isAutoPlay) => {
    const { playback } = session();
    if (isAutoPlay === true) {
      setPlayEndReason('completed');
      // Only the device playing says a song ended. It goes on to the next one by itself rather
      // than in silence until the server answers.
      if (isActive())
        void act({ type: 'ended', itemId: playback?.itemId }, () => showMove(predict('ended')));
      return;
    }
    setPlayEndReason('next');
    void act({ type: 'next', itemId: playback?.itemId }, () => showMove(predict('next')));
  },
  previous: () => {
    setPlayEndReason('previous');
    void act({ type: 'previous' }, () => showMove(predict('previous')));
  },
  seek: (seconds) => {
    const audio = getAudioElement();
    const active = isActive() && audio;
    if (active) audio.currentTime = seconds;
    else intent = { playing: playingNow(), positionMs: seconds * 1000, at: Date.now() };
    usePlayerStore.setState({ currentTime: seconds });
    // Dragging the bar seeks many times a second; the server needs only where it stops.
    clearTimeout(seekTimer);
    const { itemId, active: output } = session().playback ?? {};
    seekTimer = setTimeout(() => {
      seekTimer = null;
      if (!itemId || !session().live) return;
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
  addToQueue: (songs) => {
    const list = (Array.isArray(songs) ? songs : [songs]).filter(Boolean);
    if (list.length) void send({ type: 'add', songs: list });
  },
  // The server moves nothing that's queued already; a song from a chat usually isn't.
  playNext: (song) => {
    if (song) void send({ type: 'add', songs: [song], next: true });
  },
  addRecommendations: (songs, forSongId) => {
    const itemId = itemIdOf(forSongId);
    if (!isActive() || !itemId || itemId !== session().playback?.itemId) return;
    void send({ type: 'add', autoplay: true, basedOn: itemId, songs }, { quiet: true });
  },
  removeFromQueueBelow: (songId) => {
    const items = session().items;
    const index = items.findIndex((item) => item.song.id === songId);
    const itemIds = index === -1 ? [] : items.slice(index + 1).map((item) => item.id);
    if (itemIds.length) void send({ type: 'remove', itemIds });
  },
  clearQueue: () => void send({ type: 'clear' }),
  replaceQueue: (songs, keepCurrentSong) => {
    const list = Array.isArray(songs) ? songs : [songs];
    const current = player().currentSong;
    if (keepCurrentSong && current) {
      void loadSongs([current, ...list.filter((song) => song.id !== current.id)], 0, {
        positionMs: currentPositionMs(),
        playing: playingNow(),
      });
    } else void loadSongs(list, 0, { playing: false });
  },
  toggleShuffle: () => void send({ type: 'shuffle', enabled: !session().playback?.shuffle }),
  toggleRepeat: () => {
    const modes = ['off', 'all', 'one'];
    const now = session().playback?.repeat ?? 'off';
    void send({ type: 'repeat', mode: modes[(modes.indexOf(now) + 1) % modes.length] });
  },
  setAutoplay: (enabled) => void send({ type: 'autoplay', enabled: Boolean(enabled) }),
  stop: () => {
    if (!isActive()) return;
    void act({ type: 'pause' }, () => {
      getAudioElement()?.pause();
      return true;
    });
  },
};

const route = (action, ...args) => {
  if (!session().live || !socket?.connected || !routes[action]) return false;
  routes[action](...args);
  return true;
};

// ── Devices ─────────────────────────────────────────────────────────────────

export const changeRemoteVolume = (deviceId, volume) => {
  if (remoteDeviceOf(session())?.deviceId !== deviceId) return;
  return send({ type: 'volume', deviceId, volume });
};

/** "Play here" or "play there". Starts playing if it was paused and you chose this tab. */
export const transferTo = async (deviceId) => {
  const here = deviceId === session().deviceId;
  // Inside the click: lets this tab start sound when the answer comes back.
  if (here && !isActive()) {
    const audio = getAudioElement();
    // Prime the browser inside the gesture without playing a stale track while we wait.
    if (audio && audio.paused) {
      audio.play().catch(() => {});
      audio.pause();
    }
  }
  return send({ type: 'transfer', deviceId, playing: here });
};

/** The browser blocked sound when playback moved here; this is the tap it was waiting for. */
export const resumeAfterTap = () => {
  setSession({ needsTap: false });
  getAudioElement()
    ?.play()
    .then(() => send({ type: 'play' }))
    .catch(() => {});
};

// ── The connection ──────────────────────────────────────────────────────────

/** What this tab played while offline, to take back if nothing happened elsewhere meanwhile. */
const resumeOf = () => {
  const { playback } = session();
  const audio = getAudioElement();
  const song = player().currentSong;
  if (!playback || !isMe(playback.active) || !audio || !song) return undefined;
  return {
    rev: playback.rev,
    songId: song.id,
    positionMs: Math.round(audio.currentTime * 1000),
    playing: !audio.paused,
  };
};

/** The first device to connect brings what it had queued before this existed. */
const seedFromLocal = () => {
  const { playlist, currentSong, currentTime } = player();
  if (!playlist.length || !currentSong) return;
  const index = playlist.findIndex((song) => song.id === currentSong.id);
  void loadSongs(playlist, index, {
    seed: true,
    positionMs: Math.round(currentTime * 1000),
    playing: false,
  });
};

const sameSongs = (songs, items) =>
  songs.length === items.length && songs.every((song, i) => song.id === items[i].song.id);

/**
 * This tab kept playing while offline and nothing happened elsewhere meanwhile, but its list
 * did change: a song chosen that the queue doesn't have, or songs queued. It sends that list,
 * rather than dropping what you did offline.
 */
const offlineListOf = (snapshot, list, heldQueueRev) => {
  const { playlist, currentSong } = list;
  if (!currentSong || !playlist.some((song) => song.id === currentSong.id)) return null;
  if (snapshot.resumed === 'missing') return list;
  if (snapshot.resumed !== 'taken' || snapshot.queue?.rev !== heldQueueRev) return null;
  const items = snapshot.queue.unchanged ? session().items : (snapshot.queue.items ?? []);
  return sameSongs(playlist, items) ? null : list;
};

const hello = async () => {
  clearTimeout(helloTimer);
  if (!socket?.connected || joining) return;
  const generation = connection;
  joining = true;
  const deviceId = getDeviceId();
  const heldQueueRev = session().queueRev;
  // Before the answer replaces it with the server's.
  const { playlist, currentSong } = player();
  try {
    const snapshot = await socket.timeout(HELLO_TIMEOUT_MS).emitWithAck('player:hello', {
      deviceId,
      volume: player().volume,
      beforeMute: player().volume === 0 ? player().lastAudibleVolume : undefined,
      resume: resumeOf(),
      queue: knownQueue(),
    });
    if (connection !== generation) return;
    if (!snapshot || snapshot.error) throw new Error('Player session unavailable');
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
    // Held, so following the server's older list doesn't stop the song this tab is playing.
    if (offline) holds += 1;
    applySnapshot(snapshot);

    if (offline) {
      const index = offline.playlist.findIndex((song) => song.id === offline.currentSong.id);
      await loadSongs(offline.playlist, index, {
        positionMs: Math.round((getAudioElement()?.currentTime ?? 0) * 1000),
        playing: playingHere(),
      });
      if (connection !== generation) return;
      holds = Math.max(0, holds - 1);
      settle({ ok: true });
    }
    void ping();
  } catch {
    if (connection !== generation) return;
    // Still connected but no answer: try again. Until then the player works on its own.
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
  // This tab plays on its own now; it isn't showing another device's music any more.
  if (remote) usePlayerStore.setState({ isPlaying: playingHere(), isLoading: false });
  intent = null;
};

/** The browser knows the network went before the socket does: stop waiting on it. */
const onBrowserOffline = () => {
  if (session().live || session().link || joining) goOffline();
};

const onBrowserOnline = () => {
  if (!socket) return;
  // Straight away, rather than at the end of the socket's back-off.
  if (socket.connected) void hello();
  else socket.connect();
};

const startTimers = () => {
  ticker ??= setInterval(tick, 500);
  schedulePing();
  reporter ??= setInterval(() => {
    if (getAudioElement() && !getAudioElement().paused) reportPosition();
  }, REPORT_EVERY_MS);
};

const stopTimers = () => {
  [ticker, reporter].forEach((timer) => timer && clearInterval(timer));
  clearTimeout(pinger);
  clearTimeout(helloTimer);
  ticker = pinger = reporter = helloTimer = null;
};

const onVisible = () => {
  if (document.visibilityState === 'visible') void ping();
};

/**
 * Signing out: this tab leaves your shared player at once, before the slow part. It tells the
 * server it no longer plays, so your other devices don't show it playing, and stops following
 * it, so nothing heard while signing out can start the music again.
 */
export const leavePlayer = () => {
  if (isActive()) void send({ type: 'release' }, { quiet: true });
  resetConnection();
  setSession({ live: false, devices: [], link: null, lostRemote: null });
};

/** Called once the signed-in socket exists. Returns a function that undoes it. */
export const bindPlayerSocket = (newSocket) => {
  socket = newSocket;
  const handlers = {
    connect: hello,
    disconnect: goOffline,
    connect_error: () => {
      if (!session().live) setLink('offline');
    },
    'player:playback': applyPlayback,
    'player:queue': applyQueue,
    'player:queue-edit': applyEdit,
    'player:volume': ({ deviceId, volume }, ack) => {
      const audio = getAudioElement();
      if (
        !isActive() ||
        session().deviceId !== deviceId ||
        !audio ||
        !Number.isFinite(volume) ||
        volume < 0 ||
        volume > 1
      )
        return ack(null);
      try {
        player().handleVolumeChange(volume);
        if (Math.abs(audio.volume - volume) > 0.001) {
          player().setVolume(audio.volume);
          return ack(null);
        }
        ack(audio.volume);
      } catch {
        ack(null);
      }
    },
    'player:devices': ({ devices }) => setSession({ devices: devices ?? [] }),
  };
  Object.entries(handlers).forEach(([event, handler]) => newSocket.on(event, handler));
  if (newSocket.connected) void hello();
  let volumeTimer;
  const unsubscribeVolume = usePlayerStore.subscribe((next, before) => {
    if (next.volume === before.volume) return;
    clearTimeout(volumeTimer);
    volumeTimer = setTimeout(() => {
      if (newSocket.connected && session().live)
        newSocket.emit('player:volume-state', player().volume);
    }, 250);
  });
  setPlayerRouter(route);
  startTimers();
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('offline', onBrowserOffline);
  window.addEventListener('online', onBrowserOnline);

  return () => {
    Object.entries(handlers).forEach(([event, handler]) => newSocket.off(event, handler));
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('offline', onBrowserOffline);
    window.removeEventListener('online', onBrowserOnline);
    clearTimeout(volumeTimer);
    unsubscribeVolume();
    setPlayerRouter(null);
    stopTimers();
    resetConnection();
    socket = null;
    followed = { songId: null, jumps: null, active: false };
    usePlayerSessionStore.setState({
      live: false,
      playback: null,
      items: [],
      queueRev: 0,
      devices: [],
      needsTap: false,
      link: null,
      lostRemote: null,
    });
  };
};
