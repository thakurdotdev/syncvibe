import { test } from 'node:test';
import assert from 'node:assert/strict';
import { themeKeys } from './themes.logic';

test('embeds lyrics once, restores provider order, and falls back on invalid vectors', async (t) => {
  const config = {
    DATABASE_URL: 'postgres://localhost/themes_test',
    MUSIC_EMBEDDING_PORT: '12345',
    MUSIC_EMBEDDING_MODEL: 'fixture',
  };
  for (const [key, value] of Object.entries(config)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const { default: db } = await import('@/utils/sequelize');
  const { indexMeanings, inferDescription } = await import('./themes.service');
  let pending = true;
  const written = [];
  t.mock.method(db, 'query', async (sql, options) => {
    if (sql.includes('INSERT INTO song_themes')) {
      written.push(...JSON.parse(options.bind.batch));
      pending = false;
      return [{ song_id: 'first' }, { song_id: 'second' }];
    }
    return pending
      ? [
          { id: 'first', stamp: 't', lyrics: 'My old street' },
          { id: 'second', stamp: 't', lyrics: 'तेरे बिना' },
        ]
      : [];
  });
  let invalid = false;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++;
    assert.equal(url, 'http://127.0.0.1:12345/v1/embeddings');
    assert.equal(options.redirect, 'error');
    const { input, model } = JSON.parse(options.body);
    assert.equal(model, 'fixture');
    const data = input
      .map((text, index) => ({
        index,
        embedding: invalid ? [0, 0] : /old street|hometown|family/i.test(text) ? [2, 0] : [0, 2],
      }))
      .reverse();
    if (calls === 1) assert.equal(data.length, themeKeys.length);
    return Response.json({ data });
  });
  const refreshed = [];
  await indexMeanings(async (id) => {
    refreshed.push(id);
  });
  assert.deepEqual(refreshed, ['first', 'second']);
  assert.deepEqual(written[0].themes, ['home']);
  assert.deepEqual(written[0].embedding, [1, 0]);
  assert.deepEqual(written[1].themes, ['longing']);
  await indexMeanings();
  assert.equal(calls, 2);
  assert.deepEqual(await inferDescription('my hometown'), ['home']);
  pending = true;
  invalid = true;
  await indexMeanings();
  assert.equal(written.at(-1).embedding, null);
  assert.deepEqual(written.at(-1).themes, ['longing']);
  assert.deepEqual(await inferDescription('my hometown'), []);
});
