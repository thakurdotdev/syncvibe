import assert from 'node:assert/strict';
import { it } from 'node:test';
import { musicRequest, sameTimedMusic, shouldPlay } from './commands.ts';
import { reached, waitForPlayback, watchLateStart } from './playback.ts';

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

it('separates a duration before sleep timer and compares the actual song request and time', () => {
  const text = 'play Dhurandhar songs';
  const spoken = text + ' and at 10 minutes sleep timer';
  for (const suffix of [
    'and at 10 minutes sleep timer',
    'and set a 10-minute sleep timer.',
    'with a 10 minute sleep timer',
    'and add 10 mins sleep timer',
    'and set sleep timer for 10 minutes',
  ]) {
    const input = text + ' ' + suffix;
    assert.deepEqual(musicRequest(input), { text, minutes: 10 });
    assert.ok(sameTimedMusic(spoken, input));
  }
  for (const input of [
    text,
    text + ' and stop after 20 minutes',
    'play other songs and stop after 10 minutes',
  ])
    assert.ok(!sameTimedMusic(spoken, input));
  for (const suffix of [
    'and at 0 minutes sleep timer',
    'and not a 10 minute sleep timer',
    'and at 10 minutes sleep timer then skip',
    'and at 10:30 sleep timer',
  ]) {
    const input = text + ' ' + suffix;
    assert.deepEqual(musicRequest(input), { text: input });
  }
});

it('verifies the intended skip target and its playback state', () => {
  const goal = { songId: 'a', action: 'next', targetId: 'b' };
  assert.equal(reached(goal, { songId: 'c', playing: true }), false);
  assert.equal(reached(goal, { songId: 'b', playing: false }), false);
  assert.equal(reached(goal, { songId: 'b', playing: true }), true);
  assert.equal(reached({ ...goal, playing: false }, { songId: 'b', playing: false }), true);
});
it('unsubscribes immediately on acknowledgement or cancellation', async () => {
  for (const cancel of [true, false]) {
    let changed,
      removed = 0,
      playing = false;
    const controller = new AbortController();
    const work = waitForPlayback(
      { songId: 'a', action: 'play' },
      () => ({ songId: 'a', playing }),
      () => true,
      5000,
      (fn) => {
        changed = fn;
        return () => removed++;
      },
      controller.signal
    );
    playing = true;
    if (cancel) controller.abort();
    else changed();
    assert.equal(await work, !cancel);
    assert.equal(removed, 1);
  }
});

it('accepts a slow native start after the old deadline and stops observing', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  let notify,
    removed = 0;
  const goal = { action: 'play', songId: 'requested' };
  const state = { songId: 'requested', playing: false };
  const pending = waitForPlayback(
    goal,
    () => state,
    () => true,
    undefined,
    (fn) => {
      notify = fn;
      return () => removed++;
    }
  );
  t.mock.timers.tick(6100);
  assert.equal(removed, 0);
  state.playing = true;
  notify();
  assert.equal(await pending, true);
  assert.equal(removed, 1);
});

it('never acknowledges an unrelated song even after a slow start', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const pending = waitForPlayback(
    { action: 'play', songId: 'requested' },
    () => ({ songId: 'previous', playing: true }),
    () => true
  );
  t.mock.timers.tick(13000);
  assert.equal(await pending, false);
});

it('clears a late playback failure once, without reviving cancelled or superseded requests', () => {
  for (const outcome of ['started', 'cancelled', 'different', 'room']) {
    let notify,
      removed = 0,
      success = 0;
    let state = { songId: 'requested', playing: false };
    const stop = watchLateStart(
      'requested',
      () => state,
      (fn) => {
        notify = fn;
        return () => removed++;
      },
      () => success++
    );
    assert.equal(success, 0);
    if (outcome === 'cancelled') stop();
    state =
      outcome === 'room'
        ? null
        : { songId: outcome === 'different' ? 'other' : 'requested', playing: true };
    notify();
    state = { songId: 'requested', playing: true };
    notify();
    stop();
    assert.equal(removed, 1);
    assert.equal(success, Number(outcome === 'started'));
  }
});

it('keeps working during a confirmed buffer but bounds a permanently stalled load', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  for (const starts of [true, false]) {
    const state = { songId: 'target', playing: false, buffering: true };
    let removed = false,
      notify;
    const pending = waitForPlayback(
      { songId: 'target', action: 'play' },
      () => state,
      () => true,
      undefined,
      (fn) => {
        notify = fn;
        return () => {
          removed = true;
        };
      }
    );
    t.mock.timers.tick(12500);
    assert.equal(removed, false);
    if (starts) {
      state.playing = true;
      state.buffering = false;
      notify();
    } else t.mock.timers.tick(12000);
    assert.equal(await pending, starts);
    assert.ok(removed);
  }
});
