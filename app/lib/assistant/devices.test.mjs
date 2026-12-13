import assert from 'node:assert/strict';
import { it } from 'node:test';
import { assessSpeech } from './decision.ts';
import { titleAlternatives } from './commands.ts';
import { deviceCommand, resolveDevice, transferConfirmed, sameDeviceRequest } from './devices.ts';

const phone = { deviceId: 'here', name: 'Galaxy M06', mobile: true };
const laptop = { deviceId: 'pc', name: 'Chrome on Windows', mobile: false };
const third = { deviceId: 'third', name: 'Firefox on Linux', mobile: false };
const state = {
  deviceId: phone.deviceId,
  devices: [phone, laptop],
  live: true,
  playback: {
    itemId: 'item',
    song: { id: 'song' },
    active: phone,
    activeOnline: true,
    timeline: { playing: true },
  },
};
const remote = { ...state, playback: { ...state.playback, active: laptop } };
const resolve = (text, s = state) => resolveDevice(deviceCommand(text, s.devices), s);

it('moves to the only other connected player in either direction', () => {
  for (const text of [
    'play in another device',
    'Play on the other device',
    'switch to another',
    'move playback to the other device',
    'another device',
    'dusre device pe chalao',
  ]) {
    assert.equal(resolve(text).device, laptop, text);
    assert.equal(resolve(text, remote).device, phone, text);
  }
});
it('this and that stay relative to the speaking phone even when playback is remote', () => {
  for (const text of [
    'Play here',
    'Play in this device',
    'Continue on this phone',
    'is phone pe bajao',
  ]) {
    assert.equal(resolve(text, remote).device, phone);
    assert.equal(resolve(text).already, true);
  }
  assert.equal(resolve('play on that device', remote).already, true);
  assert.equal(resolve('play there').device, laptop);
  assert.throws(() => resolve('play on that phone'), /No matching/);
  const paused = { ...remote, playback: { ...remote.playback, timeline: { playing: false } } };
  assert.equal(resolve('play on that device', paused).already, false);
});
it('uses a unique type, browser or exact name, and never chooses by list order', () => {
  const many = { ...state, devices: [third, laptop, phone] };
  for (const text of ['play on chrome', 'play on Chrome on Windows', 'play on my Windows'])
    assert.equal(resolve(text, many).device, laptop);
  assert.equal(resolve('play on my laptop').device, laptop);
  assert.equal(resolve('play on my phone', many).device, phone);
  assert.equal(resolve('play on Galaxy M06', many).device, phone);
  for (const text of ['play on another device', 'play on my computer'])
    assert.throws(() => resolve(text, many), /Which device/);
  assert.throws(
    () =>
      resolve('play on Chrome', {
        ...state,
        devices: [phone, laptop, { ...laptop, deviceId: 'copy' }],
      }),
    /same name/
  );
});
it('refuses missing, disconnected or songless targets and ignores unrelated requests', () => {
  assert.throws(
    () => resolve('play on another device', { ...state, devices: [phone] }),
    /No matching/
  );
  assert.throws(() => resolve('play here', { ...state, live: false }), /reconnect/);
  assert.throws(() => resolve('play here', { ...state, playback: null }), /song first/);
  for (const text of [
    'Play In The End',
    'play on my way',
    'Play Sanam Re next',
    'send play here to Chandan',
    'play another song',
    'do not play here',
  ])
    assert.equal(deviceCommand(text, state.devices), null, text);
  assert.equal(deviceCommand('play on another device and skip', state.devices), 'invalid');
});
it('only confirms a live playing session on the expected track and destination', () => {
  const goal = resolve('play there');
  assert.ok(transferConfirmed(goal, remote));
  assert.ok(!transferConfirmed(goal, state));
  for (const patch of [
    { activeOnline: false },
    { timeline: { playing: false } },
    { itemId: 'changed' },
    { song: { id: 'different' } },
    { active: null },
  ])
    assert.ok(!transferConfirmed(goal, { ...remote, playback: { ...remote.playback, ...patch } }));
  assert.ok(!transferConfirmed(goal, { ...remote, live: false }));
});

it('reserves the bare shortcut for two devices and keeps alternative destinations distinct', () => {
  assert.equal(resolve('Another.').device, laptop);
  assert.equal(resolve('another', remote).device, phone);
  assert.equal(deviceCommand('another', [phone]), null);
  assert.equal(deviceCommand('another', [phone, laptop, third]), null);
  assert.equal(resolve('play on my other device').device, laptop);
  assert.equal(resolve('play on another one').device, laptop);
  assert.equal(resolve('play on that').device, laptop);
  assert.ok(sameDeviceRequest('Play on the other device', 'play on another device', state.devices));
  assert.ok(!sameDeviceRequest('play here', 'play there', state.devices));
  assert.ok(!sameDeviceRequest('play on laptop', 'play on windows', state.devices));
  assert.ok(!sameDeviceRequest('play here', 'play another song', state.devices));
});

it('never treats conflicting device targets as alternate spellings of a song', () => {
  const quality = (first, second) =>
    assessSpeech(
      [
        { text: first, confidence: 0.95 },
        { text: second, confidence: 0.9 },
      ],
      (a, b) =>
        sameDeviceRequest(a.text, b.text, state.devices) ?? titleAlternatives([a, b]).length > 0
    );
  assert.equal(quality('Play on this device', 'Play on that device'), 'conflict');
  assert.equal(quality('Play on the other device', 'Play on another device'), 'strong');
  assert.equal(quality('Play Chana Meriya', 'Play Channa Mereya'), 'strong');
});
