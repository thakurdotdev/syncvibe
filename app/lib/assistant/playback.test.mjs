import assert from 'node:assert/strict';
import { it } from 'node:test';
import { musicRequest, shouldPlay } from './commands.ts';
import { reached, waitForPlayback } from './playback.ts';

it('requires explicit creation, playback and a matching playlist name', () => {
  const plan = { filters: { playlist: 'Drive' }, preview: true, playRequested: true };
  const request = 'Create a playlist called Drive and play it';
  for (const text of [
    request,
    'Make a workout playlist and play it',
    'Gym ke liye playlist bana ke chala do',
    'प्लेलिस्ट बना के चला दो।',
  ])
    assert.ok(shouldPlay(text, plan), text);
  for (const text of [
    'Create a playlist called Home and play it',
    'Make a playlist',
    'Suggest a playlist and play it',
    'Make a playlist but don’t save it and play it',
    'Make a playlist then invite Max and play it',
  ])
    assert.equal(shouldPlay(text, plan), false, text);
  assert.equal(shouldPlay(request, { ...plan, playRequested: undefined }), false);
  assert.equal(shouldPlay(request, { filters: {} }), false);
  assert.ok(shouldPlay(request, { filters: plan.filters }));
  assert.ok(shouldPlay('Play Tum Hi Ho', { filters: {} }));
});

it('extracts a sleep timer only from a combined music request', () => {
  for (const text of ['Play Tum Hi Ho', 'Make a playlist called Drive and play it']) {
    assert.deepEqual(musicRequest(text + ', and set a sleep timer for 30 minutes.'), {
      text,
      minutes: 30,
    });
    assert.deepEqual(musicRequest(text + ' and stop after 10 mins'), { text, minutes: 10 });
  }
  for (const text of [
    'Send play music and stop after 30 minutes to Rahul',
    'Play music and stop after 0 minutes',
    'Play music and stop after 1 minute and stop after 5 minutes',
    'Play my OTP 123456 and stop after 10 mins',
    'Play music in a room and stop after 10 mins',
  ])
    assert.deepEqual(musicRequest(text), { text });
});

it('requires the requested track and state, and a track change for skip', () => {
  const goal = { action: 'play', songId: 'a' };
  const playing = { songId: 'a', playing: true };
  assert.ok(reached(goal, playing));
  assert.ok(!reached(goal, { ...playing, playing: false }));
  assert.ok(!reached(goal, { ...playing, songId: 'b' }));
  assert.ok(!reached({ ...goal, action: 'next' }, playing));
  assert.ok(!reached({ ...goal, action: 'previous' }, { songId: null, playing: false }));
  assert.ok(reached({ ...goal, action: 'pause' }, { songId: 'a', playing: false }));
});

it('stops waiting on cancellation, timeout or loss of the player', async () => {
  const goal = { action: 'play', songId: 'a' };
  assert.equal(
    await waitForPlayback(
      goal,
      () => assert.fail(),
      () => false
    ),
    false
  );
  assert.equal(
    await waitForPlayback(
      goal,
      () => null,
      () => true
    ),
    false
  );
  assert.equal(
    await waitForPlayback(
      goal,
      () => ({ songId: 'a', playing: false }),
      () => true,
      0
    ),
    false
  );
  let reads = 0;
  assert.ok(
    await waitForPlayback(
      goal,
      () => ({ songId: 'a', playing: ++reads === 2 }),
      () => true
    )
  );
});
