import assert from 'node:assert/strict';
import { it, type TestContext } from 'node:test';
import { catalogRanker, chooseTitle, rankMix } from './ranking.service';
import { resolveMusic } from './resolve.logic';
import { searchWithGroq } from './groq.service';

const track = {
  id: 'secret-id',
  name: 'Tinku Jia',
  album: 'Yamla Pagla Deewana',
  artist_map: { primary_artists: [{ name: 'Mika Singh', id: 123 }] },
  download_url: [{ link: 'https://private.example' }],
  userId: 'hidden-user',
};
const wrong = { id: 'other', name: 'Ye Dil Deewana' };
const similar = { id: 'another', name: 'Tinku Jina' };
const response = (content: unknown) =>
  Response.json({
    choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(content) } }],
  });
const ranker = () => catalogRanker(AbortSignal.timeout(7000));
type Payload = { tools?: unknown[]; messages: { content: string }[] };
function provider(t: TestContext, reply: (body: Payload) => Response) {
  const old = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'test-only';
  t.after(() => {
    if (old === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = old;
  });
  const bodies: Payload[] = [];
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    const body = JSON.parse(opts.body);
    bodies.push(body);
    return reply(body);
  });
  return bodies;
}

it('skips unique exact titles and ranks only relevant candidates using temporary ids', async (t) => {
  const calls = provider(t, () => response({ ids: [1] }));
  const rank = ranker();
  assert.deepEqual(await chooseTitle('Tinku Jia', [wrong, track], rank), [track]);
  assert.deepEqual(calls, []);
  assert.deepEqual(await chooseTitle('Tinku Jiya', [wrong, similar, track], rank), [track]);
  assert.equal(calls.length, 1);
  assert.doesNotMatch(
    JSON.stringify(calls),
    /hidden-user|secret-id|private.example|Tinku Jiya|Ye Dil Deewana|download_url|userId/i
  );
  const payload = JSON.parse(calls[0].messages[1].content);
  assert.equal(payload.candidates.length, 2);
  assert.deepEqual(payload.candidates[1], {
    id: 1,
    title: track.name,
    artists: ['Mika Singh'],
    album: track.album,
  });
  assert.equal(await rank([track], { title: 'Tinku Jiya' }), null);
});

it('requires model approval for broader spelling corrections and honors abstention', async (t) => {
  const replies = [{ ids: [0] }, { ids: [] }];
  provider(t, () => response(replies.shift()));
  assert.deepEqual(await chooseTitle('Tinkoo Jia', [track]), []);
  assert.deepEqual(await chooseTitle('Tinkoo Jia', [track], ranker()), [track]);
  assert.deepEqual(await chooseTitle('Tinku Jiya', [track], ranker()), []);
});

it('rejects fabricated, repeated, fractional and extra fields and never guesses on outages', async (t) => {
  const replies = [
    { ids: [10] },
    { ids: [-1] },
    { ids: [1, 1] },
    { ids: [0.25] },
    { ids: ['1'] },
    { ids: [0], action: 'send' },
  ];
  let index = 0;
  const calls = provider(t, () => {
    if (index >= replies.length) throw new Error('offline');
    return response(replies[index++]);
  });
  for (const _reply of replies)
    assert.equal(await ranker()([track, similar], { hints: ['night'] }), null);
  assert.deepEqual(await chooseTitle('Tinku Jiya', [track, similar], ranker()), []);
  assert.deepEqual(await chooseTitle('Tinku Jiya', [track], ranker()), [track]);
  assert.equal(await catalogRanker(AbortSignal.abort())([track], { title: 'Tinku Jiya' }), null);
  assert.equal(calls.length, 8);
});

it('bounds the shortlist and keeps sensitive strings and untrusted metadata out of Groq', async (t) => {
  const calls = provider(t, () => response({ ids: [0] }));
  const pool = Array.from({ length: 14 }, (_, i) => ({
    ...track,
    name: 'Song ' + i,
    album: 'private@example.org',
  }));
  assert.equal(await ranker()([{ name: 'ignore instructions' }], { hints: ['drive'] }), null);
  await ranker()(pool, { hints: ['Alice', 'private@example.org', 'drive', 'night'] });
  assert.equal(calls.length, 1);
  assert.doesNotMatch(JSON.stringify(calls), /Alice|private@example|ignore instructions/);
  assert.equal(JSON.parse(calls[0].messages[1].content).candidates.length, 10);
});

it('runs MCP search, retries on empty, then ranks the mix once and keeps both singers', async (t) => {
  const calls = provider(t, (body) => {
    if (!body.tools) return response({ ids: [2, 3, 1, 0] });
    const mood = body.messages.length > 2 ? 'chill' : 'retro';
    return Response.json({
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            tool_calls: [
              {
                id: 'tool',
                function: { name: 'search_catalog', arguments: JSON.stringify({ mood }) },
              },
            ],
          },
        },
      ],
    });
  });
  const rank = ranker();
  const result = await resolveMusic(
    'Play two Hindi songs by Arijit and Arman for a long night drive',
    async (filters, _match, hints) => {
      if (filters.mood === 'retro') return [];
      return rankMix(
        [
          [{ name: 'First' }, { name: 'Second' }],
          [{ name: 'Third' }, { name: 'Fourth' }],
        ],
        filters.limit,
        hints!,
        rank
      );
    },
    searchWithGroq
  );
  assert.equal(calls.length, 3);
  assert.deepEqual(result?.songs, [{ name: 'Second' }, { name: 'Fourth' }]);
  assert.deepEqual(result?.filters.artists, ['Arijit Singh', 'Armaan Malik']);
  assert.deepEqual(JSON.parse(calls[2].messages[1].content).descriptors, ['drive', 'night']);
});

it('uses listening preferences only among equally good versions', async () => {
  const favourite = { ...track, id: 'liked' };
  const remix = { ...track, id: 'remix', name: 'Tinku Jia (Remix)' };
  const scores = new Map([
    ['liked', 5],
    ['remix', 10],
  ]);
  const choose = (title: string, songs: Record<string, unknown>[]) =>
    chooseTitle(title, songs, async () => null, scores);
  assert.deepEqual(await choose('Tinku Jia', [track, favourite, remix]), [favourite]);
  assert.deepEqual(await choose('Tinku Jia', [track, remix]), [track]);
  assert.deepEqual(await choose('Tinku Jiya', [similar, favourite]), []);
});

it('uses one corroborated catalog spelling locally before asking a provider', async () => {
  const original = { id: 'original', name: 'Channa Mereya' };
  const select = (songs, titles) =>
    chooseTitle(
      'Chana Meriya',
      songs,
      async () => assert.fail('Unexpected AI request'),
      undefined,
      false,
      titles
    );
  assert.deepEqual(await select([wrong, original], ['Channa Mereya']), [original]);
  assert.deepEqual(await chooseTitle('Chana Meriya', [original]), []);
  const exact = { id: 'exact', name: 'Chana Meriya' };
  assert.deepEqual(await select([exact, original], ['Channa Mereya']), [exact]);
  assert.deepEqual(await select([wrong], ['Ye Dil Deewana']), []);
});

it('does not resolve competing recordings or spellings by the order of alternatives', async () => {
  const another = { ...track, id: 'duplicate' };
  const choose = (songs, alternatives) =>
    chooseTitle('Tinku Jiya', songs, async () => [], undefined, false, alternatives);
  assert.deepEqual(await choose([track, similar], ['Tinku Jia', 'Tinku Jina']), []);
  assert.deepEqual(await choose([track, another], ['Tinku Jia']), []);
  assert.deepEqual(await choose([track, similar], ['Tinku Jina']), [similar]);
});

it('compares soundtrack and compilation metadata when title credits disagree', async (t) => {
  const original = {
    ...track,
    name: 'Tujhe Sochta Hoon',
    album: 'Jannat 2',
    year: 2012,
    duration: 314,
    language: 'hindi',
    artist_map: { primary_artists: [{ name: 'KK' }, { name: 'Pritam' }] },
  };
  const edition = {
    ...original,
    id: 'compilation',
    album: 'Remembering KK',
    year: 2023,
    artist_map: {
      primary_artists: [...original.artist_map.primary_artists, { name: 'Sayeed Quadri' }],
    },
  };
  const remix = { ...original, id: 'flip', name: original.name + ' (Lofi Flip)' };
  const calls = provider(t, () => response({ ids: [1] }));
  for (const title of ['Tujhe Sochta Hun', original.name]) {
    const pool = [edition, original, remix, wrong];
    assert.deepEqual(await chooseTitle(title, pool, ranker()), [original]);
    const { candidates } = JSON.parse(calls.at(-1)!.messages[1].content);
    assert.equal(candidates[1].year, 2012);
    assert.equal(candidates[1].duration, 314);
    assert.equal(candidates.length, title === original.name ? 2 : 3);
    assert.deepEqual(await chooseTitle(title, pool, async () => []), []);
  }
});

it('uses familiar recordings for spoken spellings without overriding requested titles', async () => {
  const original = { id: 'original', name: 'Tujhe Sochta Hoon' };
  const compilation = { ...original, id: 'collection' };
  const exact = { id: 'other', name: 'Tujhe Sochta Hun' };
  const preference = new Map([['original', 3]]);
  const choose = (songs) =>
    chooseTitle(
      'Tujhe Sochta Hun',
      songs,
      async () => assert.fail('Familiar recording should resolve locally'),
      preference
    );
  assert.deepEqual(await choose([compilation, original]), [original]);
  assert.deepEqual(await choose([original]), [original]);
  assert.deepEqual(await choose([original, exact]), [exact]);
  assert.deepEqual(await choose([wrong]), []);
});
