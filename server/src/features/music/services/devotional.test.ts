import assert from 'node:assert/strict';
import { it } from 'node:test';
import { devotionalTitle, devotionalPlaylist } from './moods';

it('recognizes devotional recordings without matching fragments of artist names', () => {
  const title = new RegExp(devotionalTitle, 'i');
  const playlist = new RegExp(devotionalPlaylist, 'i');
  for (const name of [
    'Shri Hanuman Chalisa',
    'हनुमान चालीसा',
    'Bhakti Sagar',
    'Morning Bhajans',
    'Ramayani',
    'Sampoorna Ram Katha',
    'रामायण',
  ])
    assert.match(name, title);
  for (const name of ['Shivani', 'Best of Shivam', 'Krishnakumar', 'Aartiya'])
    assert.doesNotMatch(name, playlist);
  assert.doesNotMatch('Shiv', title);
  assert.match('Hanuman Jayanti', playlist);
});

it('keeps autoplay in the devotional pool even when no eligible tracks remain', async (t) => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://localhost/play_next_test';
  t.after(() => {
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  });
  const { default: db } = await import('@/utils/sequelize');
  const { cache } = await import('@/utils/redis');
  const { getRelatedSongIds, getPlayNextSongs } = await import('./play-next.service');
  t.mock.method(cache, 'get', async () => null);
  t.mock.method(cache, 'set', async () => true);
  const hymn = {
    songId: 'seed',
    name: 'Hanuman Chalisa',
    language: 'hindi',
    duration: 300,
    artistNames: 'Hariharan',
  };
  t.mock.method(db, 'query', async (sql: string, { replacements }) => {
    assert.match(sql, /s\.name ~\* :devotionalTitle/);
    assert.match(sql, /s\."albumName" ~\* :devotionalTitle/);
    assert.match(sql, /p\.name ~\* :pattern/);
    if (replacements.baseSongId) return [{ ...hymn, devotional: true }];
    assert.deepEqual(replacements.languages, ['hindi']);
    return [
      hymn,
      { ...hymn, songId: 'cover', name: 'Hanuman Chalisa (Live)' },
      { ...hymn, songId: 'short', name: 'Aarti', duration: 10 },
      { ...hymn, songId: 'next', name: 'Shiv Bhajan', singer: 'Another singer' },
    ];
  });
  assert.deepEqual(await getRelatedSongIds('seed'), ['next']);
  assert.deepEqual(await getPlayNextSongs({ baseSongId: 'seed', excludeSongIds: ['next'] }), []);
});
