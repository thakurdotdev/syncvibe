import assert from 'node:assert/strict';
import { it } from 'node:test';

it('ranks editorial matches by mood and applies listener vetoes even on a shared cache hit', async (t) => {
  const previous = process.env.DATABASE_URL;
  const engine = process.env.RECO_ENGINE;
  process.env.DATABASE_URL = 'postgres://localhost/play_next_test';
  delete process.env.RECO_ENGINE;
  t.after(() => {
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
    if (engine === undefined) delete process.env.RECO_ENGINE;
    else process.env.RECO_ENGINE = engine;
  });
  const { default: db } = await import('@/utils/sequelize');
  const { cache } = await import('@/utils/redis');
  const { Song, HistorySong, SongLike, SongDislike, ArtistDislike, MusicTaste } =
    await import('@/models/index');
  const { getRelatedSongIds, getPlayNextSongs, getPlayNextForRoom } =
    await import('./play-next.service');
  const track = (id: string, singer = id, name = id) => ({
    songId: id,
    name,
    language: 'hindi',
    duration: 210,
    artistNames: singer + ', Film Star',
    singer,
    songData: {
      id,
      name,
      artist_map: { primary_artists: [{ id: singer, name: singer }] },
      download_url: id === 'broken' ? [] : [{ link: 'audio' }],
    },
  });
  const seed = track('seed', 'voice');
  const local = [
    track('party', 'voice'),
    { ...track('stale'), songData: { ...track('stale').songData, language: 'punjabi' } },
    { ...track('foreign', 'voice'), language: 'punjabi' },
    track('actor', 'unrelated'),
    track('mix', 'voice', 'Melody (Remix)'),
    track('original', 'voice', 'Melody'),
  ];
  const linked = [
    'match',
    'skip',
    'finish',
    'queued',
    'disliked',
    'blocked',
    'broken',
    'reserve',
  ].map((id) => track(id));
  const values = new Map<string, unknown>();
  t.mock.method(cache, 'get', async (key: string) => values.get(key) ?? null);
  t.mock.method(cache, 'set', async (key: string, value: unknown) => {
    values.set(key, value);
    return true;
  });
  t.mock.method(db, 'query', async (sql: string) => {
    if (sql.includes('FROM evidence'))
      return ['editor', 'artist'].flatMap((source) => Array(3).fill({ source, language: 'hindi' }));
    if (sql.includes('AS devotional')) return [seed];
    if (sql.includes('matches.lists'))
      return [
        { ...track('wedding', 'DJ', 'Byah Ki Bahar'), lists: '5' },
        { ...track('bhajan', 'Singer', 'Khatu Shyam'), lists: '1' },
      ];
    if (sql.includes('AS strength')) return linked.map((row) => ({ ...row, strength: '0.35' }));
    if (sql.includes('AS mood'))
      return ['seed', 'match', 'party'].map((songId) => ({
        songId,
        mood: songId === 'party' ? 'party' : 'sad',
        lists: '2',
      }));
    return [];
  });
  t.mock.method(Song, 'findAll', async ({ limit }) =>
    limit ? local : [seed, ...local, ...linked]
  );
  t.mock.method(HistorySong, 'findAll', async () => []);
  t.mock.method(SongLike, 'findAll', async () => []);
  t.mock.method(MusicTaste, 'findByPk', async () => null);
  t.mock.method(ArtistDislike, 'findAll', async () => [{ artistId: 'blocked' }]);
  t.mock.method(SongDislike, 'findAll', async () => [{ song: track('disliked') }]);
  const related = await getRelatedSongIds('seed');
  assert.equal(related[0], 'match');
  assert.ok(related.includes('original'));
  for (const id of ['mix', 'party', 'actor', 'foreign']) assert.ok(!related.includes(id), id);
  const params = {
    baseSongId: 'seed',
    skippedSongIds: ['skip'],
    finishedSongIds: ['finish'],
    excludeSongIds: ['queued'],
    limit: 3,
  };
  assert.deepEqual(
    (await getPlayNextSongs({ ...params, userId: 1 })).map((s) => s.id),
    ['match', 'reserve', 'original']
  );
  assert.ok(values.has('pn:shown:1'));
  assert.deepEqual(
    (await getPlayNextSongs({ ...params, userId: 1 })).map((s) => s.id),
    ['match', 'reserve', 'original']
  );
  assert.deepEqual(
    (await getPlayNextSongs(params)).map((s) => s.id),
    ['match', 'disliked', 'blocked']
  );
  const key = [...values.keys()].find((k) => k.startsWith('pn:h12:'))!;
  values.set(key, ['foreign', 'stale', 'match']);
  assert.deepEqual(
    (await getPlayNextSongs(params)).map((s) => s.id),
    ['match']
  );
  for (const listenerIds of [[], [1]]) {
    assert.deepEqual(
      (await getPlayNextForRoom({ baseSongId: 'seed', listenerIds, limit: 1 })).map((s) => s.id),
      ['match']
    );
  }

  seed.language = 'unknown';
  values.delete(key);
  assert.equal((await getPlayNextSongs(params))[0]?.id, 'match');
  assert.equal(
    (await getPlayNextForRoom({ baseSongId: 'seed', listenerIds: [], limit: 1 }))[0]?.id,
    'match'
  );
  assert.equal(seed.language, 'unknown');
  Object.assign(seed, {
    songId: 'regional',
    language: 'rajasthani',
    name: 'Mara Sanvariya Ji Seth',
  });
  assert.deepEqual(await getRelatedSongIds('regional'), ['bhajan']);
  Object.assign(seed, {
    songId: 'seed',
    language: 'hindi',
    name: 'Go Go Govinda',
    devotional: true,
    songData: {
      ...seed.songData,
      artist_map: {
        ...seed.songData.artist_map,
        artists: [{ role: 'starring', name: 'Film Star' }],
      },
    },
  });
  values.delete(key);
  assert.ok(!(await getRelatedSongIds('seed')).includes('bhajan'));
});
