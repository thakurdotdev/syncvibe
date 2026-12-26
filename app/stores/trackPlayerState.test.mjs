import assert from 'node:assert/strict';
import { it } from 'node:test';
import { playbackForSync } from './trackPlayerState.ts';

it('never publishes a pause while a song starts, buffers or seeks', () => {
  const samples = [
    { ready: false, playing: false },
    { ready: true, playing: false },
    { ready: true, playing: true },
    { ready: false, playing: false },
    { ready: true, playing: true },
  ];
  const reports = samples.map((sample) =>
    playbackForSync({ songId: 'new', ...sample }, 'new', true)
  );
  assert.deepEqual(reports, [null, null, true, null, true]);
});

it('reports confirmed pauses but ignores old tracks and late play events', () => {
  const native = { songId: 'new', ready: true, playing: false };
  assert.equal(playbackForSync(native, 'new', false), false);
  assert.equal(playbackForSync({ ...native, playing: true }, 'new', false), null);
  assert.equal(playbackForSync(native, 'other', false), null);
  assert.equal(playbackForSync({ ...native, songId: null }, undefined, false), null);
});
