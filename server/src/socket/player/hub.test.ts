import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { Server } from 'socket.io';
import { deviceGone, deviceHello, LOST_GRACE_MS, resetHub, runCommand } from './hub';
import { queueHash } from './session';
import { sessionStore } from './store';

const START = 1_000_000;
const USER = '7';
const PHONE = { deviceId: 'phone-1', name: 'Phone', mobile: true };
const WEB = { deviceId: 'web-1', name: 'Chrome', mobile: false };
const song = (id: string) => ({ id, name: `Song ${id}`, duration: 200 });

const realStore = { ...sessionStore };

const setup = () => {
  const sent: { room: string; event: string; payload: any }[] = [];
  const io = {
    to: (room: string) => ({
      emit: (event: string, payload: any) => sent.push({ room, event, payload }),
    }),
  } as unknown as Server;
  const events = (event: string) => sent.filter((s) => s.event === event).map((s) => s.payload);
  const last = (event: string) => events(event).at(-1);
  return { io, sent, events, last };
};

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: START });
  sessionStore.touch = () => {};
  sessionStore.load = async () => null;
  sessionStore.flush = async () => {};
});
afterEach(() => {
  resetHub();
  mock.timers.reset();
  Object.assign(sessionStore, realStore);
});

test('a song started on a remote plays on the device already playing', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: PHONE, socketId: 's-phone' });
  await deviceHello(io, USER, { device: WEB, socketId: 's-web' });

  await runCommand(io, USER, PHONE, { type: 'load', songs: [song('a'), song('b')] });
  assert.equal(last('player:playback').active.deviceId, 'phone-1');

  await runCommand(io, USER, WEB, { type: 'load', songs: [song('c')] });
  assert.equal(last('player:playback').active.deviceId, 'phone-1');
  assert.equal(last('player:playback').song.id, 'c');

  await runCommand(io, USER, WEB, { type: 'play', here: true });
  assert.equal(last('player:playback').active.deviceId, 'web-1');
});

test('the queue goes out whole, then as edits on top of the last revision', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: WEB, socketId: 's-web' });
  await runCommand(io, USER, WEB, { type: 'load', songs: [song('a')] });
  const whole = last('player:queue');
  assert.equal(whole.items.length, 1);

  const result = await runCommand(io, USER, WEB, { type: 'add', songs: [song('b')] });
  assert.deepEqual(result, { ok: true, added: 1 });
  const edit = last('player:queue-edit');
  assert.equal(edit.rev, whole.rev + 1);
  assert.equal(edit.edit.type, 'add');
});

test('autoplay songs are taken only from the device playing, for the song playing', async () => {
  const { io } = setup();
  await deviceHello(io, USER, { device: PHONE, socketId: 's-phone' });
  await deviceHello(io, USER, { device: WEB, socketId: 's-web' });
  await runCommand(io, USER, PHONE, { type: 'load', songs: [song('a')] });
  const snapshot = await deviceHello(io, USER, { device: WEB, socketId: 's-web' });
  const itemId = snapshot.playback.itemId!;

  const fromRemote = await runCommand(io, USER, WEB, {
    type: 'add',
    autoplay: true,
    basedOn: itemId,
    songs: [song('r1')],
  });
  assert.deepEqual(fromRemote, { ok: true, ignored: true });

  const stale = await runCommand(io, USER, PHONE, {
    type: 'add',
    autoplay: true,
    basedOn: 'an-old-item',
    songs: [song('r1')],
  });
  assert.deepEqual(stale, { ok: true, ignored: true });

  const fresh = await runCommand(io, USER, PHONE, {
    type: 'add',
    autoplay: true,
    basedOn: itemId,
    songs: [song('r1')],
  });
  assert.deepEqual(fresh, { ok: true, added: 1 });
});

test('the playing device dropping off pauses at once, then nobody is playing', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: PHONE, socketId: 's-phone' });
  await runCommand(io, USER, PHONE, { type: 'load', songs: [song('a')] });
  mock.timers.tick(3000);

  deviceGone(io, USER, PHONE.deviceId, 's-phone');
  let playback = last('player:playback');
  assert.equal(playback.activeOnline, false);
  assert.equal(playback.active.deviceId, 'phone-1');
  assert.equal(playback.timeline.playing, false);
  assert.equal(playback.timeline.positionMs, 3000);

  mock.timers.tick(LOST_GRACE_MS);
  playback = last('player:playback');
  assert.equal(playback.active, null);
  assert.equal(playback.timeline.playing, false);
  assert.equal(playback.timeline.positionMs, 3000);
});

test('coming back within the grace period with what it played takes playback back', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: PHONE, socketId: 's-phone' });
  await runCommand(io, USER, PHONE, { type: 'load', songs: [song('a')] });
  const heardRev = last('player:playback').rev;
  deviceGone(io, USER, PHONE.deviceId, 's-phone');
  mock.timers.tick(5000);
  await deviceHello(io, USER, {
    device: PHONE,
    socketId: 's-phone-2',
    resume: { rev: heardRev, songId: 'a', positionMs: 5000, playing: true },
  });
  mock.timers.tick(LOST_GRACE_MS);
  assert.equal(last('player:playback').active.deviceId, 'phone-1');
  assert.equal(last('player:playback').timeline.playing, true);
});

test('coming back after a change elsewhere follows the session instead', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: PHONE, socketId: 's-phone' });
  await deviceHello(io, USER, { device: WEB, socketId: 's-web' });
  await runCommand(io, USER, PHONE, { type: 'load', songs: [song('a'), song('b')] });
  const heardRev = last('player:playback').rev;
  deviceGone(io, USER, PHONE.deviceId, 's-phone');
  await runCommand(io, USER, WEB, { type: 'next' });
  await deviceHello(io, USER, {
    device: PHONE,
    socketId: 's-phone-2',
    resume: { rev: heardRev, songId: 'a', positionMs: 5000, playing: true },
  });
  assert.equal(last('player:playback').song.id, 'b');
  assert.equal(last('player:playback').timeline.playing, false);
});

test("an old socket closing doesn't take away the device's new connection", async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: PHONE, socketId: 's-old' });
  await deviceHello(io, USER, { device: PHONE, socketId: 's-new' });
  deviceGone(io, USER, PHONE.deviceId, 's-old');
  assert.deepEqual(
    last('player:devices').devices.map((d: { deviceId: string }) => d.deviceId),
    ['phone-1']
  );
});

test('starting while the playing device is offline moves playback to the one asking', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: PHONE, socketId: 's-phone' });
  await deviceHello(io, USER, { device: WEB, socketId: 's-web' });
  await runCommand(io, USER, PHONE, { type: 'load', songs: [song('a')] });
  await runCommand(io, USER, WEB, { type: 'pause' });
  deviceGone(io, USER, PHONE.deviceId, 's-phone');

  await runCommand(io, USER, WEB, { type: 'play' });
  assert.equal(last('player:playback').active.deviceId, 'web-1');
  assert.equal(last('player:playback').timeline.playing, true);
});

test('transfer needs the device to be connected', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: WEB, socketId: 's-web' });
  await runCommand(io, USER, WEB, { type: 'load', songs: [song('a')] });
  const result = await runCommand(io, USER, WEB, { type: 'transfer', deviceId: 'phone-1' });
  assert.equal(result.ok, false);

  await deviceHello(io, USER, { device: PHONE, socketId: 's-phone' });
  await runCommand(io, USER, WEB, { type: 'transfer', deviceId: 'phone-1' });
  assert.equal(last('player:playback').active.deviceId, 'phone-1');
});

test('a failed play-item does not move playback', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: PHONE, socketId: 's-phone' });
  await deviceHello(io, USER, { device: WEB, socketId: 's-web' });
  await runCommand(io, USER, PHONE, { type: 'load', songs: [song('a')] });
  const result = await runCommand(io, USER, WEB, { type: 'play-item', itemId: 'nope', here: true });
  assert.equal(result.ok, false);
  assert.equal(last('player:playback').active.deviceId, 'phone-1');
});

test('coming back long after the grace period, with nothing changed, keeps playing', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: PHONE, socketId: 's-phone' });
  await deviceHello(io, USER, { device: WEB, socketId: 's-web' });
  await runCommand(io, USER, PHONE, { type: 'load', songs: [song('a'), song('b')] });
  const heardRev = last('player:playback').rev;
  deviceGone(io, USER, PHONE.deviceId, 's-phone');
  mock.timers.tick(LOST_GRACE_MS + 60000);
  assert.equal(last('player:playback').active, null);

  const reply = await deviceHello(io, USER, {
    device: PHONE,
    socketId: 's-phone-2',
    resume: { rev: heardRev, songId: 'b', positionMs: 30000, playing: true },
  });
  assert.equal(reply.resumed, 'taken');
  assert.equal(last('player:playback').active.deviceId, 'phone-1');
  assert.equal(last('player:playback').song.id, 'b');
  assert.equal(last('player:playback').timeline.playing, true);
});

test('a lost device coming back after someone else changed things follows them', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: PHONE, socketId: 's-phone' });
  await deviceHello(io, USER, { device: WEB, socketId: 's-web' });
  await runCommand(io, USER, PHONE, { type: 'load', songs: [song('a'), song('b')] });
  const heardRev = last('player:playback').rev;
  deviceGone(io, USER, PHONE.deviceId, 's-phone');
  mock.timers.tick(LOST_GRACE_MS + 1000);
  await runCommand(io, USER, WEB, { type: 'next' });

  const reply = await deviceHello(io, USER, {
    device: PHONE,
    socketId: 's-phone-2',
    resume: { rev: heardRev, songId: 'a', positionMs: 30000, playing: true },
  });
  assert.equal(reply.resumed, 'ignored');
  assert.equal(last('player:playback').active, null);
});

test('a device that still holds the current queue is not sent it again', async () => {
  const { io } = setup();
  await deviceHello(io, USER, { device: WEB, socketId: 's-web' });
  await runCommand(io, USER, WEB, { type: 'load', songs: [song('a'), song('b')] });
  const first = await deviceHello(io, USER, { device: PHONE, socketId: 's-phone' });
  const items = (first.queue as { items: { id: string }[] }).items;
  assert.equal(items.length, 2);
  const known = { rev: first.queue.rev, hash: queueHash(items) };

  const again = await deviceHello(io, USER, { device: PHONE, socketId: 's-2', queue: known });
  assert.deepEqual(again.queue, { rev: known.rev, unchanged: true });

  await runCommand(io, USER, WEB, { type: 'add', songs: [song('c')] });
  const changed = await deviceHello(io, USER, { device: PHONE, socketId: 's-3', queue: known });
  assert.equal((changed.queue as { items: unknown[] }).items.length, 3);
});

test('a targeted playlist starts in one revision and never falls back to a different device', async () => {
  const { io, events, last } = setup();
  await deviceHello(io, USER, { device: PHONE, socketId: 'phone' });
  await deviceHello(io, USER, { device: WEB, socketId: 'browser' });
  await runCommand(io, USER, PHONE, { type: 'load', songs: [song('old')] });
  const before = events('player:playback').length;
  const request = {
    type: 'load-on-device',
    deviceId: WEB.deviceId,
    songs: [song('first'), song('second')],
  };
  assert.equal((await runCommand(io, USER, PHONE, { ...request, deviceId: 'missing' })).ok, false);
  assert.equal((await runCommand(io, USER, PHONE, { ...request, songs: [] })).ok, false);
  assert.equal(events('player:playback').length, before);
  assert.equal((await runCommand(io, USER, PHONE, request)).ok, true);
  assert.equal(events('player:playback').length, before + 1);
  assert.equal(last('player:playback').active.deviceId, WEB.deviceId);
  assert.equal(last('player:playback').song.id, 'first');
  assert.equal(last('player:playback').timeline.playing, true);
});

test('remote sleep requires the live device and item, follows track advances and pauses once', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: WEB, socketId: 'web' });
  const run = (type: string, args = {}) => runCommand(io, USER, PHONE, { type, ...args });
  await run('load-on-device', { deviceId: WEB.deviceId, songs: [song('a'), song('b')] });
  const timer = { deviceId: WEB.deviceId, itemId: last('player:playback').itemId, minutes: 1 };
  for (const invalid of [
    { itemId: 'stale' },
    { deviceId: PHONE.deviceId },
    { minutes: 1.1 },
    { minutes: 1000 },
  ])
    assert.equal((await run('sleep', { ...timer, ...invalid })).ok, false);
  assert.ok((await run('sleep', timer)).ok);
  await run('next');
  mock.timers.tick(59999);
  assert.ok(last('player:playback').timeline.playing);
  mock.timers.tick(1);
  assert.equal(last('player:playback').timeline.playing, false);
});
test('a cancelled or superseded sleep timer cannot pause new playback', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: WEB, socketId: 'web' });
  await deviceHello(io, USER, { device: PHONE, socketId: 'phone' });
  for (const action of ['cancel', 'load', 'transfer']) {
    await runCommand(io, USER, PHONE, {
      type: 'load-on-device',
      deviceId: WEB.deviceId,
      songs: [song('a')],
    });
    const cmd = {
      type: 'sleep',
      deviceId: WEB.deviceId,
      itemId: last('player:playback').itemId,
      minutes: 1,
    };
    assert.ok((await runCommand(io, USER, PHONE, cmd)).ok);
    await runCommand(
      io,
      USER,
      PHONE,
      action === 'cancel'
        ? { ...cmd, minutes: 0 }
        : { type: action, songs: [song('b')], deviceId: PHONE.deviceId, playing: true }
    );
    mock.timers.tick(60000);
    assert.ok(last('player:playback').timeline.playing, action);
  }
});

test('a fixed mix rejects autoplay additions until the next queue or explicit opt-in', async () => {
  const { io, last } = setup();
  await deviceHello(io, USER, { device: PHONE, socketId: 's-phone' });
  const command = (data: Parameters<typeof runCommand>[3]) => runCommand(io, USER, PHONE, data);
  const fixed = { type: 'load', songs: [song('one')], fixedQueue: true };
  await command(fixed);
  const playback = () => last('player:playback');
  assert.equal(playback().autoplay, false);
  const added = await command({
    type: 'add',
    autoplay: true,
    basedOn: playback().itemId,
    songs: [song('unrelated')],
  });
  assert.deepEqual(added, { ok: true, ignored: true });
  await command({ type: 'load', songs: [song('two')] });
  assert.equal(playback().autoplay, true);
  await command(fixed);
  await command({ type: 'autoplay', enabled: true });
  assert.equal(playback().autoplay, true);
  await command({ type: 'autoplay', enabled: false });
  await command(fixed);
  await command({ type: 'load', songs: [song('three')] });
  assert.equal(playback().autoplay, false);
});
