import assert from 'node:assert/strict';
import { it } from 'node:test';
import { audioMatch, parseAudioIndex } from './play-next.audio';
import type { SongEntry } from './play-next.scoring';

it('isolates cache revisions and rejects invalid, duplicate and self edges', () => {
  const parse = (pairs: unknown[]) =>
    parseAudioIndex(JSON.stringify({ version: 1, songs: { seed: pairs } }));
  const index = parse([['other', 0.94]]);
  assert.equal(index.songs.get('seed')?.get('other'), 0.94);
  assert.notEqual(index.revision, parse([['other', 0.95]]).revision);
  for (const invalid of [
    [['seed', 0.9]],
    [['other', 2]],
    [['other', '1']],
    [
      ['two', 0.8],
      ['two', 0.9],
    ],
    Array(31).fill(['x', 0.9]),
  ]) {
    assert.throws(() => parse(invalid));
  }
});

it('requires duration and title support to remove alternate spellings', () => {
  const seed = {
    name: 'Kun Faaya Kun',
    language: 'hindi',
    duration: 473,
    isVariant: false,
  } as SongEntry;
  const song = { ...seed, name: 'Kun Faya Kun (From "Rockstar")', duration: 469 };
  assert.ok(audioMatch(seed, song, 0.98)?.duplicate);
  assert.ok(!audioMatch(seed, { ...song, duration: 410 }, 0.98)?.duplicate);
  assert.ok(!audioMatch(seed, { ...song, name: 'Tum Ho' }, 0.98)?.duplicate);
  assert.ok(!audioMatch(seed, song, 0.96)?.duplicate);
  assert.equal(audioMatch(seed, { ...song, language: 'punjabi' }, 0.99), undefined);
  assert.ok(!audioMatch(seed, song, 0.824)?.discover);
  assert.ok(audioMatch(seed, song, 0.94)?.discover);
  assert.ok(!audioMatch(seed, { ...song, isVariant: true }, 0.95)?.discover);
});
