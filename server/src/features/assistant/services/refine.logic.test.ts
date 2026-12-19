import { it } from 'node:test';
import assert from 'node:assert/strict';
import { refineSelection } from './refine.logic';

it('carries listener constraints through mood, artist and language changes without a playlist write', () => {
  const base = {
    artists: ['Arijit Singh'],
    language: 'hindi',
    likedOnly: true,
    excludeRecentDays: 7,
    limit: 12,
    playlist: 'Old',
  };
  const mood = refineSelection(base, { field: 'mood', value: 'romantic' });
  const mix = refineSelection(mood, { field: 'artist', value: 'Shreya Ghoshal' });
  assert.deepEqual(mix?.artists, ['Arijit Singh', 'Shreya Ghoshal']);
  assert.equal(mix?.playlist, undefined);
  assert.equal(mix?.likedOnly, true);
  assert.equal(mix?.excludeRecentDays, 7);
  assert.equal(mix?.limit, 12);
  assert.equal(mix?.mood, 'romantic');
  assert.equal(mix?.language, 'hindi');
  assert.equal(refineSelection(mix, { field: 'language', value: 'punjabi' })?.language, 'punjabi');
  assert.deepEqual(base.artists, ['Arijit Singh']);
});

it('rejects invalid, unsafe or incompatible changes', () => {
  const base = { artists: ['Arijit Singh'], limit: 10 };
  for (const change of [
    { field: 'artist', value: 'Arijit' },
    { field: 'artist', value: 'OTP 123456' },
    { field: 'playlist', value: 'New' },
    { field: 'mood', value: 'unknown' },
    { field: 'language', value: 'invalid' },
    { field: 'likedOnly', value: false },
    null,
  ])
    assert.equal(refineSelection(base, change), null);
  for (const previous of [
    null,
    { ...base, title: 'Tum Hi Ho' },
    { ...base, limit: 1 },
    { ...base, artists: ['A', 'B', 'C', 'D'] },
  ])
    assert.equal(refineSelection(previous, { field: 'artist', value: 'KK' }), null);
  const liked = refineSelection({ personal: true, limit: 20 }, { field: 'likedOnly', value: true });
  assert.equal(liked?.personal, false);
  assert.equal(liked?.likedOnly, true);
});

it('allows the first filter on a scoped playlist and preserves it across changes', () => {
  const initial = { artists: [], limit: 12 };
  const hindi = { field: 'language', value: 'hindi' };
  for (const id of [undefined, 0, -1, '2', 2.5, null])
    assert.equal(refineSelection(initial, hindi, id), null);
  const filtered = refineSelection(initial, hindi, 7);
  assert.equal(filtered?.language, 'hindi');
  assert.equal(filtered?.personal, false);
  const next = refineSelection(filtered, { field: 'mood', value: 'retro' }, 7);
  assert.equal(next?.language, 'hindi');
  assert.equal(next?.mood, 'retro');
  assert.equal(next?.limit, 12);
});
