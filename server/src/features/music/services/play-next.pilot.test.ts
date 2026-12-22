import assert from 'node:assert/strict';
import { it } from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

it('discovers strong matches, keeps mood vetoes and isolates the pilot cache', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'audio-pilot-'));
  const path = join(dir, 'index.json');
  const songs = {
    seed: [
      ['new', 0.95],
      ['pop', 0.96],
      ['prayer', 0.99],
      ['bhakti', 0.99],
      ['weak', 0.824],
      ['conflict', 0.99],
      ['alternate', 0.98],
      ['artist', 0.824],
    ],
  };
  writeFileSync(path, JSON.stringify({ version: 1, songs }));
  const before = { ...process.env };
  process.env.DATABASE_URL = 'postgres://localhost/play_next_test';
  process.env.PLAY_NEXT_AUDIO_INDEX = path;
  process.env.RECO_ENGINE = 'hybrid';
  t.after(() => {
    rmSync(dir, { recursive: true });
    for (const key of ['DATABASE_URL', 'PLAY_NEXT_AUDIO_INDEX', 'RECO_ENGINE']) {
      if (before[key] === undefined) delete process.env[key];
      else process.env[key] = before[key];
    }
  });
  const { default: db } = await import('@/utils/sequelize');
  const { cache } = await import('@/utils/redis');
  const { Song } = await import('@/models/index');
  const { getRelatedSongIds } = await import('./play-next.service');
  const keys: string[] = [];
  t.mock.method(cache, 'get', async (key: string) => {
    keys.push(key);
    return null;
  });
  t.mock.method(cache, 'set', async () => true);
  const track = (songId: string, name = songId) => ({
    songId,
    name,
    language: 'hindi',
    duration: 240,
    artistNames: songId === 'artist' ? 'seed' : songId,
    songData: {},
  });
  let instrumental = false;
  let stationQueries = 0;
  const instrumentalTrack = (id: string, name = id) => ({
    ...track(id, name),
    language: 'instrumental',
  });
  let stationAvailable = true;
  t.mock.method(db, 'query', async (sql: string) => {
    if (instrumental && sql.includes('AS mood'))
      return [{ songId: 'solo', mood: 'chill', lists: '2' }];
    if (instrumental && sql.includes('matches.lists')) stationQueries++;
    if (instrumental)
      return sql.includes('AS devotional')
        ? [instrumentalTrack('solo', 'Fusion (Live) (Radio Edit)')]
        : [];
    if (sql.includes('AS devotional')) return [track('seed', 'Kun Faaya Kun')];
    if (sql.includes('matches.lists')) {
      if (!stationAvailable) throw Error('Station offline');
      return ['compatible', 'opposite', 'religious'].map((id) => ({
        ...track(id),
        singer: id,
        lists: '2',
        albumName: id === 'religious' ? 'Morning Bhajans' : '',
      }));
    }
    if (sql.includes('AS mood'))
      return [
        { songId: 'seed', mood: 'style-rock', lists: '4' },
        { songId: 'pop', mood: 'style-pop', lists: '5' },
        { songId: 'pop', mood: 'sad', lists: '2' },
        { songId: 'compatible', mood: 'sad', lists: '2' },
        { songId: 'religious', mood: 'sad', lists: '2' },
        { songId: 'opposite', mood: 'party', lists: '3' },
        { songId: 'seed', mood: 'sad', lists: '2' },
        { songId: 'prayer', mood: 'devotional', lists: '4' },
        { songId: 'conflict', mood: 'party', lists: '2' },
      ];
    return [];
  });
  t.mock.method(Song, 'findAll', async ({ limit }) =>
    instrumental
      ? limit === 48
        ? [
            instrumentalTrack('close'),
            instrumentalTrack('far'),
            instrumentalTrack('unindexed'),
            instrumentalTrack('calm', 'Sleep Meditation'),
          ]
        : []
      : limit
        ? []
        : [
            track('new'),
            track('pop'),
            track('prayer'),
            { ...track('bhakti'), albumName: 'Morning Bhajans' },
            track('weak'),
            track('conflict'),
            track('alternate', 'Kun Faya Kun'),
            track('artist'),
          ]
  );
  assert.deepEqual(await getRelatedSongIds('seed'), ['artist', 'new', 'compatible']);
  stationAvailable = false;
  assert.deepEqual(await getRelatedSongIds('seed'), ['artist', 'new']);
  assert.ok(keys.some((key) => key.startsWith('pn:h11:audio2:')));
  instrumental = true;
  mkdirSync(path + '.d');
  for (const id of ['solo', 'close', 'far', 'calm']) {
    writeFileSync(
      join(path + '.d', id + '.json'),
      JSON.stringify({
        version: 1,
        instrumental: true,
        songs: { [id]: [] },
        traits: Array(9).fill(id === 'far' ? 3 : 0),
      })
    );
  }
  assert.deepEqual(await getRelatedSongIds('solo'), ['close']);
  assert.equal(stationQueries, 0);
  instrumental = false;
  process.env.RECO_ENGINE = 'legacy';
  assert.deepEqual(await getRelatedSongIds('seed'), []);
  assert.ok(keys.includes('pn:v16:seed'));
});
