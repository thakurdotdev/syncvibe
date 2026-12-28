import { it } from 'node:test';
import assert from 'node:assert/strict';
import {
  distinctRecordings,
  preferredRecording,
  numberedAlbum,
  soundtrackAlias,
} from './recording.logic';
import { chooseTitle } from './ranking.service';

const song = (id: string, singer: string, plays: number) => ({
  id,
  name: 'Echo',
  album: 'North',
  language: 'hindi',
  duration: 212,
  play_count: plays,
  artist_map: { primary_artists: [{ name: singer }], artists: [{ role: 'Singer', name: singer }] },
});
const original = song('a', 'Alice', 10000);
const deluxe = { ...song('b', 'Alice', 11000), duration: 213, album: 'North (Deluxe Edition)' };
const other = song('c', 'Bob', 9000);
const neutral = () => 0;

it('groups matching reissues despite rounding and compilation credits, without multiplying plays', () => {
  const compilation = {
    ...deluxe,
    artist_map: { ...deluxe.artist_map, primary_artists: [{ name: 'Composer' }] },
  };
  assert.equal(preferredRecording([compilation, original], neutral), original);
  assert.deepEqual(distinctRecordings([compilation, deluxe, original, other]), [original, other]);
  assert.equal(
    preferredRecording([{ ...deluxe, duration: 211 }, compilation, original], neutral),
    original
  );
  assert.equal(preferredRecording([original, deluxe, other], neutral), undefined);
  for (const variant of [{ ...deluxe, duration: 240 }, { ...deluxe, language: 'punjabi' }, other])
    assert.equal(preferredRecording([original, variant], neutral), undefined);
});

it('uses history before artist affinity and requires a clear popularity margin', async () => {
  const hit = song('hit', 'Carol', 200000);
  const favorite = (s: Record<string, unknown>) => Number(s.id === 'c');
  assert.deepEqual(await chooseTitle('Echo', [other, hit]), [hit]);
  assert.deepEqual(
    await chooseTitle('Echo', [other, hit], undefined, undefined, false, [], favorite),
    [other]
  );
  assert.deepEqual(
    await chooseTitle('Echo', [other, hit], undefined, new Map([['hit', 2]]), false, [], favorite),
    [hit]
  );
  assert.deepEqual(await chooseTitle('Echo', [other, original]), []);
  assert.deepEqual(await chooseTitle('Echo', [other, { ...hit, play_count: undefined }]), []);
});

it('infers numbered soundtrack subtitles only with enough dated releases', () => {
  const release = (albumName: string, date: string) =>
    ['A', 'B'].map((name) => ({ albumName, name, date }));
  const rows = [
    ...release('Orbit', '2010-01-01'),
    ...release('Orbit Deluxe Edition', '2011-02-01'),
    ...release('Orbit: Beyond', '2012-01-01'),
    ...release('Orbit Returns', '2014-01-01'),
  ];
  for (const label of ['Orbit 2', 'Orbit II', 'Orbit Part 2', 'Orbit Chapter II'])
    assert.equal(soundtrackAlias(numberedAlbum(label)!, rows), 'orbit beyond');
  assert.equal(soundtrackAlias(numberedAlbum('Orbit III')!, rows), 'orbit returns');
  assert.equal(soundtrackAlias(numberedAlbum('Orbit 4')!, rows), undefined);
  assert.equal(soundtrackAlias(numberedAlbum('Orbit 2')!, rows.slice(2)), undefined);
  assert.equal(
    soundtrackAlias(numberedAlbum('Orbit 2')!, [...rows, ...release('Orbit East', '2012-01-01')]),
    undefined
  );
  assert.equal(
    soundtrackAlias(numberedAlbum('Orbit 2')!, [...rows, ...release('Orbit 2', '2016-01-01')]),
    undefined
  );
  assert.equal(numberedAlbum('Summer of 69'), undefined);
});

it('prefers the original to more popular editions across catalog album shapes', () => {
  const first = { ...original, album: { name: 'North' } };
  for (const copy of [
    { ...deluxe, album: { name: deluxe.album } },
    { ...deluxe, album: undefined, album_name: deluxe.album },
    { ...deluxe, album: {}, album_name: deluxe.album },
  ]) {
    assert.equal(preferredRecording([copy, first], neutral), first);
    assert.equal(preferredRecording([first, copy], neutral), first);
  }
});
