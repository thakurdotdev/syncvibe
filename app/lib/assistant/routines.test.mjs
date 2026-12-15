import { it } from 'node:test';
import assert from 'node:assert/strict';
import { routineCommand, resolveRoutine } from './routines.ts';
import { planSteps, executeSteps } from './sequence.ts';

function fixture() {
  const rows = new Map();
  const store = {
    getItem: async (key) => rows.get(key) ?? null,
    setItem: async (key, data) => {
      rows.set(key, data);
    },
  };
  const ask = (text, selection, owner = '1', active = () => true) =>
    resolveRoutine(routineCommand(text), owner, store, active, selection);
  return { ask, rows };
}
const selection = {
  minutes: 42,
  filters: {
    artists: ['Arijit Singh'],
    mood: 'romantic',
    limit: 15,
    likedOnly: true,
    language: 'hindi',
    excludeRecentDays: 4,
    playlist: 'Old playlist',
    steps: [{ kind: 'save' }],
  },
  songs: [{ id: 'secret', url: 'private link' }],
};

it('resolves local presets, language and one-time timer overrides', async () => {
  const { ask, rows } = fixture();
  const gym = (await ask('Gym mode in Hindi for 40 minutes')).routine;
  assert.equal(gym.filters.mood, 'workout');
  assert.equal(gym.filters.language, 'hindi');
  assert.equal(gym.minutes, 40);
  assert.equal((await ask('Run my gym routine')).routine.minutes, undefined);
  assert.equal((await ask('Night mode for 12 mins.')).routine.minutes, 12);
  assert.equal((await ask('Night mode')).routine.minutes, 30);
  assert.equal((await ask('Play something I’ll love')).routine.filters.personal, true);
  assert.equal(rows.size, 0);
});
it('remembers only selection filters and a verified timer across requests, scoped to this account', async () => {
  const { ask, rows } = fixture();
  await ask('Remember this as my driving routine', selection);
  const raw = [...rows.values()][0];
  assert.doesNotMatch(raw, /playlist|secret|steps|private link|songs/i);
  assert.match((await ask('List my routines')).message, /driving/);
  assert.match((await ask('Describe my driving routine')).message, /Arijit Singh.*42 minutes/);
  const saved = (await ask('DRIVING mode')).routine;
  assert.equal(saved.filters.excludeRecentDays, 4);
  assert.equal(saved.filters.likedOnly, true);
  assert.equal(saved.minutes, 42);
  await assert.rejects(ask('Driving mode', undefined, '2'), /No such/);
  await assert.rejects(ask('Remember this as my Driving routine', selection), /in use/);
  await ask('Replace my driving routine with this', { ...selection, minutes: 10 });
  assert.equal((await ask('Run my driving routine')).routine.minutes, 10);
  await ask('Forget my driving routine');
  await assert.rejects(ask('Driving mode'), /No such/);
});
it('allows explicit preset replacement and restores defaults when forgotten', async () => {
  const { ask } = fixture();
  await assert.rejects(ask('Remember this as my gym routine', selection), /in use/);
  await ask('Replace my Gym routine with this', selection);
  assert.equal((await ask('Gym mode')).routine.minutes, 42);
  await ask('Reset gym mode');
  assert.equal((await ask('Gym mode')).routine.filters.mood, 'workout');
});
it('does not convert dictation, private instructions, missing selections, or canceled requests into saved routines', async () => {
  const { ask, rows } = fixture();
  for (const text of [
    'Send Gym mode to Rahul',
    'Message Sam about night mode',
    'Create a playlist called Gym mode',
    'Play a song',
  ])
    assert.equal(routineCommand(text), null, text);
  for (const text of [
    'Night mode for 0 minutes',
    'Gym mode and send this to Rahul',
    'Remember this as my send OTP routine',
    'Start my gym routine and invite Rahul',
  ])
    assert.equal(routineCommand(text)?.kind, 'invalid', text);
  await assert.rejects(ask('Remember this as my driving routine'), /first/);
  assert.equal(
    await ask('Remember this as my driving routine', selection, '1', () => false),
    undefined
  );
  assert.equal(rows.size, 0);
});
it('sanitizes injected steps and refuses malformed storage without overwriting it', async () => {
  const { ask, rows } = fixture();
  await ask('Remember this as my driving routine', selection);
  const key = [...rows.keys()][0];
  rows.set(key, JSON.stringify([{ ...selection, name: 'driving', steps: [{ kind: 'message' }] }]));
  const { routine } = await ask('Driving mode');
  assert.equal(routine.filters.playlist, undefined);
  assert.equal(routine.steps, undefined);
  const job = planSteps(
    { kind: 'music', filters: routine.filters, songs: [{ id: 'a' }] },
    { play: true, minutes: routine.minutes }
  );
  assert.deepEqual(
    job.steps.map((step) => step.kind),
    ['play', 'timer']
  );
  await executeSteps(job, {
    active: () => true,
    blocked: () => null,
    save: () => assert.fail(),
    play: async () => true,
    timer: () => true,
  });
  assert.equal(job.timerMinutes, 42);
  rows.set(key, '{');
  await assert.rejects(ask('Remember this as my night routine', selection), /read/);
  assert.equal(rows.get(key), '{');
});

it('retains lyric themes and exclusions when saving a routine', async () => {
  const { ask } = fixture();
  await ask('Remember this as my evening routine', {
    filters: { artists: [], limit: 10, themes: ['rain', 'night'], excludeThemes: ['heartbreak'] },
  });
  const saved = (await ask('Evening mode')).routine;
  assert.deepEqual(saved.filters.themes, ['rain', 'night']);
  assert.deepEqual(saved.filters.excludeThemes, ['heartbreak']);
});
