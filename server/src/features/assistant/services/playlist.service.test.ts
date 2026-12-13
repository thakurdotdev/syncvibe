import assert from 'node:assert/strict';
import { it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { UniqueConstraintError } from 'sequelize';

it('saves catalog rows in requested order and verifies a concurrent winner before returning it', async (t) => {
  const url = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://localhost/assistant_test';
  t.after(() => {
    if (url === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = url;
  });
  const { saveSelection } = await import('./playlist.service');
  const { default: db } = await import('@/utils/sequelize');
  const { default: Playlist } = await import('@/models/music/playlist.model');
  const { default: PlaylistSong } = await import('@/models/music/playlist-song.model');
  const { default: Song } = await import('@/models/music/song.model');
  const input = { requestId: randomUUID(), name: 'Midnight Drive', songs: ['b', 'a'] };
  let existing;
  let collide = false;
  const transaction = {};
  const rows = [
    { id: 1, songId: 'a', songData: { name: 'First' } },
    { id: 2, songId: 'b', songData: { name: 'Second' } },
  ];
  let items = [];
  t.mock.method(db, 'transaction', async (run) => run(transaction));
  t.mock.method(Playlist, 'findOne', async ({ where }) => {
    assert.deepEqual(where, { userId: 42, assistantRequestId: input.requestId });
    return existing;
  });
  t.mock.method(Song, 'findAll', async () => rows);
  t.mock.method(PlaylistSong, 'findAll', async () => items);
  const insert = t.mock.method(Playlist, 'create', async (data, options) => {
    assert.equal(options.transaction, transaction);
    assert.equal(data.userId, 42);
    existing = { ...data, id: 7 };
    if (collide) throw new UniqueConstraintError({});
    return existing;
  });
  t.mock.method(PlaylistSong, 'bulkCreate', async (data, options) => {
    assert.equal(options.transaction, transaction);
    items = data;
  });
  for (const songs of [[], ['a', 'a'], ['a', '!'], [{ id: 'a' }], ['a', 'b', 'missing']])
    assert.equal(await saveSelection(42, { ...input, songs }), null);
  assert.equal(insert.mock.callCount(), 0);
  const saved = await saveSelection(42, input);
  assert.deepEqual(saved, { id: 7, added: 2 });
  assert.deepEqual(
    items.map((item) => [item.position, item.songRefId, item.songData.name]),
    [
      [1, 2, 'Second'],
      [2, 1, 'First'],
    ]
  );
  assert.deepEqual(await saveSelection(42, input), saved);
  assert.equal(await saveSelection(42, { ...input, name: 'Different' }), null);
  assert.equal(await saveSelection(42, { ...input, songs: ['a', 'b'] }), null);
  assert.equal(insert.mock.callCount(), 1);
  existing = undefined;
  collide = true;
  assert.deepEqual(await saveSelection(42, input), saved);
});
