import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  audioMood,
  traitFit,
  styleMatch,
  sparseAudio,
  reserveSimilarity,
  audioForSeed,
  audioMatch,
  audioBaseline,
  parseAudioIndex,
} from './play-next.audio';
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

it('recognizes relative standouts without lowering the discovery threshold', () => {
  const seed = { name: 'Excuses', language: 'punjabi', isVariant: false } as SongEntry;
  const candidate = { ...seed, name: 'Saada Pyaar' };
  const scores = new Map(
    [0.82, 0.84, 0.86591, 0.81, 0.83, 0.8].map((value, i) => [String(i), value])
  );
  const baseline = audioBaseline(scores);
  assert.equal(baseline, 0.83);
  const match = audioMatch(seed, candidate, 0.86591, baseline)!;
  assert.equal(match.standout, 7);
  assert.equal(match.discover, false);
  assert.equal(audioMatch(seed, candidate, 0.86591, 0.87)?.standout, 0);
  assert.equal(audioMatch(seed, { ...candidate, isVariant: true }, 0.86591, baseline)?.standout, 0);
  scores.delete('0');
  assert.equal(audioBaseline(scores), undefined);
});

it('refreshes individual seeds without restarting or invalidating other rankings', async (t) => {
  const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = await import('node:fs');
  const dir = mkdtempSync((await import('node:os')).tmpdir() + '/neighbors-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = dir + '/index';
  mkdirSync(path + '.d');
  const snapshot = (score: number) =>
    JSON.stringify({ version: 1, songs: { seed: [['target', score]] } });
  const old = parseAudioIndex(snapshot(0.82));
  assert.equal((await audioForSeed(path, 'seed', old))?.revision, old.revision);
  const file = path + '.d/seed.json';
  writeFileSync(file, snapshot(0.93));
  const changed = await audioForSeed(path, 'seed', old);
  assert.notEqual(changed?.revision, old.revision);
  assert.equal(changed?.neighbors.get('target'), 0.93);
  writeFileSync(file, JSON.stringify({ version: 1, songs: { seed: [] } }));
  assert.equal((await audioForSeed(path, 'seed', old))?.neighbors.size, 0);
  writeFileSync(file, '{');
  assert.equal((await audioForSeed(path, 'seed', old))?.revision, old.revision);
  assert.equal(await audioForSeed(path, '../seed', old), undefined);
});

it('infers energy only with support from several close labeled recordings', () => {
  const scores = new Map([
    ['a', 0.91],
    ['b', 0.91],
    ['c', 0.91],
    ['d', 0.81],
  ]);
  const labels = new Map([
    ['a', 'sad'],
    ['b', 'romantic'],
    ['d', 'party'],
  ]);
  assert.equal(audioMood(scores, labels), undefined);
  labels.set('c', 'chill');
  assert.equal(audioMood(scores, labels), 'soft');
  labels.set('c', 'party');
  assert.equal(audioMood(scores, labels), undefined);
  labels.set('a', 'party');
  labels.set('b', 'party');
  assert.equal(audioMood(scores, labels), 'party');
  labels.set('c', 'devotional');
  assert.equal(audioMood(scores, labels), undefined);
});

it('permits close originals only for sparse slowed or lo-fi queues', () => {
  const slowed = {
    name: 'Duniyaa (Slowed Reverbed)',
    language: 'hindi',
    isVariant: true,
  } as SongEntry;
  const original = { ...slowed, name: 'Jis Din Tum', isVariant: false };
  assert.ok(reserveSimilarity(slowed, original, 0.91));
  assert.ok(!reserveSimilarity(original, slowed, 0.93));
  assert.ok(!reserveSimilarity(slowed, original, 0.89));
  assert.ok(!reserveSimilarity(slowed, { ...original, language: 'tamil' }, 0.97));
});

it('bounds expanded shards and treats missing or malformed traits as neutral', () => {
  const pairs = Array.from({ length: 60 }, (_, i) => ['s' + i, 0.9]);
  const parse = (list: unknown[], traits: unknown) =>
    parseAudioIndex(JSON.stringify({ version: 1, songs: { seed: list }, traits }));
  assert.equal(parse(pairs, [1]).traits, undefined);
  assert.equal(parse(pairs, Array(9).fill(0)).songs.get('seed')?.size, 60);
  assert.throws(() => parse([...pairs, ['end', 0.9]], null));
  assert.equal(traitFit(undefined, [1]), 0);
});
it('recognizes strong rhythmic profiles and keeps sparse matches in context', () => {
  const profile = [1.8, -1, 0.1, -1, 0.6, 1.5, 1.5, 0, 0];
  assert.ok(
    traitFit(profile, profile) >
      traitFit(
        profile,
        profile.map((x) => -x)
      )
  );
  assert.ok(styleMatch('party', profile, profile, 'workout').aligned);
  assert.ok(!styleMatch('hiphop', profile, profile, 'party').aligned);
  const song = { name: 'Theme', isVariant: false, language: 'instrumental' } as SongEntry;
  assert.ok(sparseAudio(song, song, 0.79, 0.95, 5));
  assert.ok(!sparseAudio(song, { ...song, name: 'Sleep' }, 0.79, 0.95, 5));
  assert.ok(!sparseAudio(song, { ...song, language: 'hindi' }, 0.85, 0.88, 4));
  assert.ok(!sparseAudio(song, song, 0.78, 0.9, -5));
});
