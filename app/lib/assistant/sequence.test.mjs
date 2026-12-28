import assert from 'node:assert/strict';
import { it } from 'node:test';
import { executeSteps, parseSequence, planSteps } from './sequence.ts';

const request =
  'Create a romantic Hindi playlist with Arijit and Shreya, avoid recently played songs, save it as Midnight Drive, play it and stop after 45 minutes.';
const music = {
  kind: 'music',
  songs: [{ id: 'a' }, { id: 'b' }],
  filters: { artists: ['Arijit Singh', 'Shreya Ghoshal'], limit: 20 },
};
const options = { save: { name: 'Midnight Drive', requestId: 'one' }, play: true, minutes: 45 };
function fixture() {
  const calls = [];
  const job = planSteps(music, options);
  const fx = {
    active: () => true,
    blocked: () => null,
    save: async (name, key) => {
      calls.push([name, key]);
    },
    play: async () => {
      calls.push('play');
      return true;
    },
    timer: (minutes) => {
      calls.push(minutes);
      return true;
    },
  };
  return { calls, job, fx };
}

it('separates the selection from explicitly authorized effects', () => {
  assert.deepEqual(parseSequence(request), {
    description: 'romantic Hindi playlist with Arijit and Shreya, avoid recently played songs',
    name: 'Midnight Drive',
    minutes: 45,
  });
  assert.deepEqual(
    parseSequence('Make a playlist called Drive with Arijit and play it for 20 mins.'),
    { description: 'playlist with Arijit', name: 'Drive', minutes: 20 }
  );
  assert.deepEqual(
    parseSequence('Save these as Focus and play them, then set a sleep timer for 10 minutes'),
    { description: undefined, name: 'Focus', minutes: 10 }
  );
  assert.deepEqual(parseSequence('Create a workout playlist named Gym and play it'), {
    description: 'workout playlist',
    name: 'Gym',
  });
  for (const text of [
    'Find a playlist',
    'Send play it to Rahul',
    'Make a playlist called Drive',
    'Play Tum Hi Ho and stop after 5 minutes',
    'Save these as Drive',
  ])
    assert.equal(parseSequence(text), null, text);
});

it('rejects invalid timers, conflicting requests and unrelated actions before saving', () => {
  for (const text of [
    request.replace('45', '0'),
    request.replace('45', '1000'),
    request.replace('play it', 'do not play it'),
    request.replace('play it', 'invite Max and play it'),
    request.replace('45 minutes', '45 minutes and stop after 10 minutes'),
    request.replace('save it', 'share it with Rahul and save it'),
    request.replace('Midnight Drive', 'Drive and save it as Other'),
  ])
    assert.equal(parseSequence(text), 'invalid', text);
  assert.throws(() => planSteps(music, { ...options, play: false }));
  assert.throws(() => planSteps({ ...music, songs: [] }, options));
});

it('executes in order and never repeats completed steps', async () => {
  const { calls, job, fx } = fixture();
  const result = await executeSteps(job, fx);
  assert.match(result.message, /Saved Midnight Drive.*45 minutes/);
  await executeSteps(job, fx);
  assert.deepEqual(calls, [['Midnight Drive', 'one'], 'play', 45]);
});

it('reuses the original save key after an uncertain result', async () => {
  const { calls, job, fx } = fixture();
  const save = fx.save;
  fx.save = async (...args) => {
    await save(...args);
    throw new Error('timeout');
  };
  assert.match((await executeSteps(job, fx)).error, /save/);
  assert.deepEqual(calls, [['Midnight Drive', 'one']]);
  fx.save = save;
  await executeSteps(job, fx);
  assert.deepEqual(calls, [['Midnight Drive', 'one'], ['Midnight Drive', 'one'], 'play', 45]);
});

it('resumes after a verified save and leaves a timer failure independent of playback', async () => {
  const { calls, job, fx } = fixture();
  const play = fx.play;
  fx.play = async () => false;
  assert.match((await executeSteps(job, fx)).error, /Saved Midnight Drive.*Timer not set/);
  assert.equal(job.steps[0].kind, 'play');
  fx.play = play;
  const timer = fx.timer;
  fx.timer = () => false;
  assert.match((await executeSteps(job, fx)).error, /sleep timer/);
  assert.deepEqual(job.steps, [{ kind: 'timer', minutes: 45 }]);
  fx.timer = timer;
  await executeSteps(job, fx);
  assert.deepEqual(calls, [['Midnight Drive', 'one'], 'play', 45]);
});

it('stops on cancellation, room changes and remote playback', async () => {
  for (const boundary of [0, 1, 2]) {
    const { job, fx, calls } = fixture();
    fx.active = () => calls.length < boundary;
    assert.equal(await executeSteps(job, fx), undefined);
    assert.equal(calls.length, boundary);
  }
  for (const boundary of [0, 1, 2]) {
    const { job, fx, calls } = fixture();
    fx.blocked = (timed) => (timed && calls.length >= boundary ? 'Device changed' : null);
    assert.match((await executeSteps(job, fx)).error, /Device changed/);
    assert.equal(calls.length, boundary);
  }
});

it('reuses a remembered playlist instead of saving it again', async () => {
  const { fx, calls } = fixture();
  await executeSteps(planSteps(music, { ...options, savedAs: 'midnight drive' }), fx);
  assert.deepEqual(calls, ['play', 45]);
});

it('can name an explicitly requested timed playlist when no name is dictated', () => {
  assert.deepEqual(parseSequence('Make a workout playlist and play it for 25 minutes'), {
    description: 'workout playlist',
    name: 'My mix',
    minutes: 25,
  });
});

it('waits for the remote timer acknowledgement and retries only that step on failure', async () => {
  const run = planSteps(
    { kind: 'music', songs: [{ id: 'song' }], filters: { artists: [], limit: 1 } },
    { play: true, minutes: 10 }
  );
  let plays = 0;
  const fx = {
    active: () => true,
    blocked: () => null,
    play: async () => {
      plays++;
      return true;
    },
    timer: async () => false,
  };
  assert.match((await executeSteps(run, fx)).error, /sleep timer/);
  assert.deepEqual(run.steps, [{ kind: 'timer', minutes: 10 }]);
  assert.match((await executeSteps(run, { ...fx, timer: async () => true })).message, /10 minutes/);
  assert.equal(plays, 1);
});

it('reports only acknowledged steps and never checks off an unverified play', async () => {
  const { job, fx } = fixture();
  const remaining = [];
  fx.onAcknowledged = () => remaining.push(job.steps.map((s) => s.kind));
  const failed = await executeSteps(job, { ...fx, play: async () => false });
  assert.ok(failed.error);
  assert.deepEqual(remaining, [['play', 'timer']]);
  await executeSteps(job, fx);
  assert.deepEqual(remaining, [['play', 'timer'], ['timer'], []]);
});
