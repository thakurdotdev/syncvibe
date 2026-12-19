import assert from 'node:assert/strict';
import { it } from 'node:test';
import { listeningMix, meaningfulPlays } from './listening-mix.logic';

it('discounts false starts, quick skips and one-off plays', () => {
  const plays = (playedCount: number, skipCount: number, totalPlayTime: number, liked = false) =>
    meaningfulPlays({
      songId: 'one',
      artist: 'Artist',
      artistId: null,
      name: 'One',
      playedCount,
      skipCount,
      totalPlayTime,
      liked,
      completionRate: 0,
      lastPlayedAt: new Date(),
    });
  assert.equal(plays(20, 0, 12), 0);
  assert.equal(plays(10, 8, 600), 0);
  assert.equal(plays(1, 0, 190), 0);
  assert.equal(plays(1, 0, 190, true), 1);
  assert.equal(plays(8, 1, 1000), 7);
});
it('keeps habitual playback in one language and mood without padding the queue', () => {
  const songs = [
    'Radhe',
    'Mauja Hi Mauja',
    'Dhoom Again',
    'Sweater Weather',
    'Hanuman Chalisa',
    'Unknown',
    'Dhoom Again (Remix)',
  ].map((name, i) => ({ id: String(i), name, language: i === 3 ? 'english' : 'hindi' }));
  const moods = new Map([
    ['0', 'devotional'],
    ['1', 'party'],
    ['2', 'party'],
    ['3', 'party'],
    ['4', 'party'],
    ['6', 'party'],
  ]);
  const weights = new Map([
    ['0', 10],
    ['1', 9],
    ['2', 8],
    ['3', 7],
    ['4', 6],
    ['6', 2],
  ]);
  assert.deepEqual(listeningMix(songs, moods, weights, 20, true), [songs[1], songs[2]]);
  weights.set('0', 13);
  assert.deepEqual(listeningMix(songs, moods, weights, 20, true), [songs[0], songs[4]]);
  assert.deepEqual(listeningMix(songs, moods, new Map(), 20, true), []);
});
it('uses the same performer for unlabeled tracks and never combines arbitrary unknowns', () => {
  const songs = ['a', 'b', 'a'].map((id, i) => ({
    id: String(i),
    language: 'hindi',
    artist_map: { primary_artists: [{ id }] },
  }));
  assert.deepEqual(listeningMix(songs, new Map(), new Map(), 20, false), [songs[0], songs[2]]);
});
