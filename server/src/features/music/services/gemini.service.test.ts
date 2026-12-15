import { test } from 'node:test';
import assert from 'node:assert/strict';
import { themeKeys, themeLabel } from './themes.logic';

test('Gemini consumes a reserved slot only for catalog work and leaves live queries local', async (t) => {
  const previous = process.env;
  process.env = {
    ...previous,
    DATABASE_URL: 'postgres://localhost/gemini_test',
    GEMINI_API_KEY: 'fixture',
    MUSIC_GEMINI_DAILY_LIMIT: '0',
    MUSIC_EMBEDDING_PORT: '',
  };
  t.after(() => {
    process.env = previous;
  });
  const { default: db } = await import('@/utils/sequelize');
  const { indexGemini, geminiVersion } = await import('./gemini.service');
  const { inferDescription } = await import('./themes.service');
  const vector = [2, ...Array(767).fill(0)];
  const anchors = {};
  let allowed = false;
  let written;
  const pauses: string[] = [];
  t.mock.method(db, 'query', async (sql, options) => {
    if (sql.includes('SELECT anchors')) return [{ anchors }];
    if (sql.includes('AS excerpt'))
      return [{ id: 'a', stamp: 'today', excerpt: 'walking down a street' }];
    if (sql.includes('RETURNING provider')) return allowed ? [{}] : [];
    if (sql.includes('SET anchors')) Object.assign(anchors, JSON.parse(options.bind.entry));
    if (sql.includes('SET retry_at')) pauses.push(sql);
    if (sql.includes('UPDATE song_themes')) {
      written = options.bind;
      return [{ song_id: 'a' }];
    }
    return [];
  });
  const sent: string[] = [];
  let status = 200;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(
      url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent'
    );
    assert.equal(options.headers['x-goog-api-key'], 'fixture');
    assert.equal(options.redirect, 'error');
    const body = JSON.parse(options.body);
    assert.equal(body.outputDimensionality, 768);
    sent.push(body.content.parts[0].text);
    return Response.json({ embedding: { values: status === 201 ? [1, 2] : vector } }, { status });
  });
  const updated: string[] = [];
  const run = () =>
    indexGemini(async (id) => {
      updated.push(id);
    });
  await run();
  process.env.MUSIC_GEMINI_DAILY_LIMIT = '25';
  await run();
  allowed = true;
  assert.deepEqual(await inferDescription('private query'), []);
  assert.deepEqual(sent, []);
  for (const key of themeKeys) {
    await run();
    assert.equal(sent.at(-1), 'task: sentence similarity | query: A song about ' + themeLabel(key));
  }
  status = 429;
  await run();
  assert.match(pauses[0]!, /America\/Los_Angeles/);
  status = 201;
  await run();
  assert.match(pauses[1]!, /15 minutes/);
  assert.deepEqual(updated, []);
  status = 200;
  await run();
  assert.deepEqual(updated, ['a']);
  assert.equal(sent.at(-1), 'task: sentence similarity | query: walking down a street');
  assert.equal(written.version, geminiVersion);
  assert.equal(written.vector[0], 1);
});
