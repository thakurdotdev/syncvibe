import { it } from 'node:test';
import assert from 'node:assert/strict';

it('resolves routines against current taste, dislikes and catalog availability', async (t) => {
  const url = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://localhost/assistant_test';
  t.after(() => {
    if (url === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = url;
  });
  const { selectRoutine } = await import('./select.service');
  const { default: db } = await import('@/utils/sequelize');
  const { HistorySong, SongLike, SongDislike, ArtistDislike, MusicTaste } =
    await import('@/models/index');
  const { cache } = await import('@/utils/redis');
  const fav = {
    id: 'fav',
    name: 'New track',
    language: 'hindi',
    artist_map: { primary_artists: [{ id: 'f', name: 'Artist' }] },
  };
  const other = { id: 'other', name: 'Other', language: 'english' };
  const disliked = { id: 'disliked', name: 'Unwanted' };
  const blocked = {
    id: 'blocked',
    name: 'Blocked',
    artist_map: { primary_artists: [{ id: 'b' }] },
  };
  for (const model of [HistorySong, SongLike]) t.mock.method(model, 'findAll', async () => []);
  t.mock.method(MusicTaste, 'findByPk', async (id) => ({
    languages: id === 1 ? ['hindi'] : ['english'],
    artists: [],
  }));
  t.mock.method(SongDislike, 'findAll', async () => [
    { song: { songId: 'disliked', name: 'Unwanted' } },
  ]);
  t.mock.method(ArtistDislike, 'findAll', async () => [{ artistId: 'b' }]);
  let pool = [fav, disliked, blocked];
  t.mock.method(cache, 'get', async () =>
    pool.map((song) => ({
      songId: song.id,
      name: song.name,
      artist: 'Artist',
      score: 1,
      kind: 'new',
      song,
    }))
  );
  const reads = [];
  t.mock.method(db, 'query', async (sql, { replacements }) => {
    reads.push(replacements);
    return [other, disliked, blocked, fav].map((songData) => ({ songData }));
  });
  for (const input of [
    { playlist: 'never', mood: 'chill' },
    { artists: ['OTP 123456'] },
    { mood: 'bogus' },
    { personal: true, language: 'english' },
    { steps: [{ kind: 'send' }] },
  ])
    assert.equal(await selectRoutine(1, input), null);
  assert.equal(reads.length, 0);
  const gym = await selectRoutine(1, { mood: 'workout', limit: 1 });
  assert.deepEqual(gym.songs, [fav]);
  assert.match(reads[0].pattern, /workout/);
  const night = await selectRoutine(2, { mood: 'chill', limit: 1 });
  assert.deepEqual(night.songs, [other]);
  assert.match(reads[1].pattern, /chill/);
  assert.deepEqual((await selectRoutine(1, { personal: true })).songs, [fav]);
  assert.equal(reads.length, 2);
  pool = [disliked, blocked];
  assert.deepEqual((await selectRoutine(1, { personal: true })).songs, [fav, other]);
});
