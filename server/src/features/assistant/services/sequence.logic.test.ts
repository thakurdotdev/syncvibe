import { it } from 'node:test';
import assert from 'node:assert/strict';
import { sequenceSelection } from './sequence.logic';

it('retains both singers, mood, language and recent exclusion', () => {
  const selection = sequenceSelection(
    'romantic Hindi playlist with Arijit and Shreya, avoid recently played songs'
  );
  assert.deepEqual(selection?.artists, ['Arijit Singh', 'Shreya Ghoshal']);
  assert.equal(selection?.language, 'hindi');
  assert.equal(selection?.mood, 'romantic');
  assert.equal(selection?.excludeRecentDays, 3);
  assert.equal(selection?.playlist, undefined);
});

it('retains explicit count, library and history limits', () => {
  const selection = sequenceSelection(
    'playlist with 12 liked Hindi songs by Arijit, exclude songs played in the last seven days'
  );
  assert.equal(selection?.limit, 12);
  assert.equal(selection?.likedOnly, true);
  assert.equal(selection?.excludeRecentDays, 7);
  assert.deepEqual(selection?.artists, ['Arijit Singh']);
});
it('refuses unbounded, contradictory, sensitive or non-music input', () => {
  for (const input of [
    null,
    {},
    '',
    'playlist with my OTP 123456',
    'songs by A and B and C and D and E',
    'songs by Arijit and Arijit Singh',
    '1 song by Arijit and Shreya',
    '60 Hindi songs',
    'Hindi Punjabi songs',
    'music and invite Rahul',
    'songs by Arijit, avoid songs played in the last 500 days',
  ])
    assert.equal(sequenceSelection(input), null, String(input));
});

it('keeps explicit count when it occurs after the playlist name or before the mood', () => {
  for (const input of [
    'playlist of 30 romantic Hindi songs with Arijit and Shreya',
    '30-song romantic Hindi playlist by Arijit and Shreya',
  ]) {
    const selection = sequenceSelection(input + ', avoiding recently played songs');
    assert.equal(selection?.limit, 30);
    assert.equal(selection?.excludeRecentDays, 3);
    assert.deepEqual(selection?.artists, ['Arijit Singh', 'Shreya Ghoshal']);
  }
  assert.equal(sequenceSelection('playlist of my favorites')?.likedOnly, true);
});
