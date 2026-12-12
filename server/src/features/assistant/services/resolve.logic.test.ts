import { it } from 'node:test';
import assert from 'node:assert/strict';
import { parseMusic, validateSelection } from './music.logic';
import { resolveMusic } from './resolve.logic';

it('combines artist, language, count and mood for a named playlist', () => {
  const plan = parseMusic(
    'Create a playlist called Midnight Love with 25 Hindi romantic songs by Arijit Singh and Atif Aslam and play it'
  );
  assert.deepEqual(plan?.artists, ['Arijit Singh', 'Atif Aslam']);
  assert.equal(plan?.playlist, 'Midnight Love');
  assert.equal(plan?.mood, 'romantic');
  assert.equal(plan?.language, 'hindi');
  assert.equal(plan?.limit, 25);
});
it('understands Hinglish and personal music', () => {
  assert.deepEqual(parseMusic('Arijit Singh ke sad gaane bajao')?.artists, ['Arijit Singh']);
  assert.equal(parseMusic('Play something based on my taste')?.personal, true);
  assert.equal(parseMusic('Play Tum Hi Ho')?.title, 'Tum Hi Ho');
});
it('rejects invalid filters and unsupported requests', () => {
  for (const value of [
    {},
    { artists: ['%'] },
    { mood: 'bad' },
    { title: 'Hi', limit: 51 },
    { artists: ['a'], personal: true },
  ])
    assert.equal(validateSelection(value), null);
  assert.equal(parseMusic('Send hi to Pankaj'), null);
});
it('uses no AI for successful commands', async () => {
  const result = await resolveMusic(
    'Play Arijit Singh romantic music',
    async () => [1],
    async () => assert.fail()
  );
  assert.deepEqual(result?.songs, [1]);
});
it('limits retries to one and preserves original filters and action', async () => {
  let calls = 0;
  const result = await resolveMusic(
    'Play Arijith Singh romantic music',
    async () => {
      calls++;
      return [];
    },
    async () => ({ artists: ['Arijit Singh'], limit: 50, playlist: 'oops' })
  );
  assert.equal(calls, 2);
  assert.equal(result?.filters.playlist, undefined);
  assert.equal(result?.filters.mood, 'romantic');
  assert.equal(result?.filters.limit, 20);
});

it('keeps the song title separate from the singer', () => {
  const plan = parseMusic('Play Tum Hi Ho by Arijit Singh');
  assert.equal(plan?.title, 'Tum Hi Ho');
  assert.deepEqual(plan?.artists, ['Arijit Singh']);
  assert.equal(plan?.limit, 1);
});

it('preserves an explicit listening history window', () => {
  const plan = parseMusic(
    "Play Hindi songs by Arijit Singh that I haven't heard in the last 30 days"
  );
  assert.equal(plan?.excludeRecentDays, 30);
  assert.deepEqual(plan?.artists, ['Arijit Singh']);
});

it('uses personal recommendations for a named mix without filters', () => {
  const mix = parseMusic('Make a playlist called Midnight Love and play it.');
  assert.equal(mix?.playlist, 'Midnight Love');
  assert.equal(mix?.personal, true);
});
