import { it, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { planMusic } from './planner.service';
import { resolveMusic, trackRequest } from './resolve.logic';

function provider(t: TestContext, ...plans: unknown[]) {
  const previous = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'test-only';
  t.after(() => {
    if (previous === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previous;
  });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    calls.push(options.body);
    if (!plans.length) throw new Error('offline');
    return Response.json({
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            tool_calls: [
              {
                id: 'search',
                function: { name: 'search_catalog', arguments: JSON.stringify(plans.shift()) },
              },
            ],
          },
        },
      ],
    });
  });
  return calls;
}

it('plans a track across title, singer and album without forwarding names', async (t) => {
  const calls = provider(t, { title: 'ref1', artists: ['ref2'], album: 'ref3' });
  const result = await planMusic(
    'Play Hanuman Chalisha by Hariharan from the album Bhakti Sagar',
    async (filters) => [filters]
  );
  assert.equal(result?.songs[0]?.title, 'Hanuman Chalisha');
  assert.deepEqual(result?.filters.artists, ['Hariharan']);
  assert.equal(result?.filters.album, 'Bhakti Sagar');
  assert.equal(result?.filters.limit, 1);
  assert.equal(calls.length, 1);
  assert.doesNotMatch(calls[0]!, /Hanuman|Hariharan|Bhakti Sagar/);
});

it('keeps liked songs, listener restrictions and names bound across an inferred mood retry', async (t) => {
  const calls = provider(
    t,
    { artists: ['ref1'], mood: 'retro' },
    { artists: ['ref1'], mood: 'chill' }
  );
  const seen: string[] = [];
  const result = await planMusic(
    "Play ten Hindi liked songs by Arijit for a night drive that I haven't heard in the last seven days",
    async (filters) => {
      seen.push(filters.mood!);
      assert.equal(filters.language, 'hindi');
      assert.equal(filters.likedOnly, true);
      assert.equal(filters.excludeRecentDays, 7);
      assert.deepEqual(filters.artists, ['Arijit Singh']);
      assert.equal(filters.limit, 10);
      return filters.mood === 'chill' ? ['private-song'] : [];
    }
  );
  assert.deepEqual(seen, ['retro', 'chill']);
  assert.deepEqual(result?.songs, ['private-song']);
  assert.doesNotMatch(calls.join(''), /Arijit|private-song|seven days/);
});

it('rejects invented references, dropped albums, identity fields and unsafe fallback', async (t) => {
  provider(
    t,
    { artists: ['ref9'], album: 'ref2' },
    { artists: ['ref1'] },
    { artists: ['ref1'], album: 'ref2', userId: 2 }
  );
  for (let i = 0; i < 4; i++)
    assert.equal(
      await planMusic('Play songs by Arijit from album Aashiqui', async () => assert.fail()),
      null
    );
});

it('supports mood-only planning and falls back locally for a provider outage', async (t) => {
  const calls = provider(t, { mood: 'party' });
  assert.equal((await planMusic('Play upbeat music', async () => [1]))?.filters.mood, 'party');
  assert.equal(
    (await planMusic('Play Tum Hi Ho by Arijit', async () => [1]))?.filters.title,
    'Tum Hi Ho'
  );
  assert.equal(await planMusic('Play my password', async () => assert.fail()), null);
  assert.equal(calls.length, 2);
});

it('does not broaden an empty explicit title and performer search', async (t) => {
  const calls = provider(t, { title: 'ref1', artists: ['ref2'] });
  const result = await planMusic('Play Hanuman Chalisha by Hariharan', async (filters) => {
    assert.equal(filters.title, 'Hanuman Chalisha');
    assert.deepEqual(filters.artists, ['Hariharan']);
    return [];
  });
  assert.deepEqual(result?.songs, []);
  assert.equal(calls.length, 1);
});

it('resolves spoken singer variants and Hindi possessives to the same recording search', async (t) => {
  const inputs = [
    'Play Hanuman Chalisa by Hari Haran',
    'Hariharan ki Hanuman Chalisa bajao',
    'हरिहरन की हनुमान चालीसा बजाओ',
    'Play Hanuman Chalisa by हरीहरन',
  ];
  const calls = provider(t, ...inputs.map(() => ({ title: 'ref1', artists: 'ref2' })));
  for (const text of inputs) {
    const result = await planMusic(text, async (filters) => [filters]);
    assert.equal(result?.filters.title, 'Hanuman Chalisa', text);
    assert.deepEqual(result?.filters.artists, ['Hariharan'], text);
    assert.equal(result?.filters.limit, 1);
  }
  assert.equal(calls.length, inputs.length);
  assert.doesNotMatch(calls.join(''), /Hariharan|Hanuman|हरिहरन|चालीसा/i);
});

it('keeps a scalar artist reference and liked library across word orders', async (t) => {
  const inputs = [
    'Play my liked Hindi songs by Arijit',
    'Play three Hindi liked songs by Arijit',
    'Play my favourite Hindi tracks by Arijit',
  ];
  provider(t, ...inputs.map(() => ({ artists: 'ref1', language: 'hindi', likedOnly: true })));
  for (const text of inputs) {
    const result = await planMusic(text, async (filters) => [filters]);
    assert.equal(result?.filters.likedOnly, true, text);
    assert.equal(result?.filters.language, 'hindi', text);
    assert.deepEqual(result?.filters.artists, ['Arijit Singh'], text);
  }
});

it('keeps the artist separate from the album in either order and rejects swapped fields', async (t) => {
  provider(
    t,
    { title: 'ref1', artists: 'ref3', album: 'ref2' },
    { title: 'ref1', artists: 'ref2', album: 'ref3' }
  );
  const text = 'Play Tum Hi Ho from the movie Aashiqui 2 by Arijit Singh';
  const result = await planMusic(text, async (filters) => [filters]);
  assert.deepEqual(result?.filters.artists, ['Arijit Singh']);
  assert.equal(result?.filters.album, 'Aashiqui 2');
  assert.equal(result?.filters.title, 'Tum Hi Ho');
  assert.equal(await planMusic(text, async () => assert.fail()), null);
});

it('uses the same title and soundtrack constraints in music-only mode without a provider', async (t) => {
  const requests = provider(t);
  for (const text of [
    'Paper Planes',
    'Play Paper Planes from the film Night Sky',
    'Night Sky ka Paper Planes',
  ]) {
    const result = await planMusic(text, async (filters, match) => {
      if (filters.title === 'Night Sky ka Paper Planes') return [];
      assert.equal(filters.title, 'Paper Planes');
      if (text === 'Paper Planes') assert.equal(match, 'exactTitle');
      else assert.equal(filters.album, 'Night Sky');
      return ['recording'];
    });
    assert.deepEqual(result?.songs, ['recording']);
  }
  assert.equal(requests.length, 0);
});

it('keeps language separate from track titles, credits and albums across local routes', async (t) => {
  const calls = provider(t);
  for (const route of [planMusic, resolveMusic]) {
    for (const [text, language, artist, album] of [
      ['Play Echo in Tamil', 'tamil', false, false],
      ['Play Tamil Echo', 'tamil', false, false],
      ['Echo in Tamil', 'tamil', false, false],
      ['Play Hindi Echo from the album North', 'hindi', false, true],
      ['Play Echo by Alice in Tamil', 'tamil', true, false],
      ['Echo in English by Alice from North', 'english', true, true],
      ['Play हिंदी Echo from North by Alice', 'hindi', true, true],
      ['Play Echo by Alice from North in Punjabi', 'punjabi', true, true],
    ] as const) {
      const result = await route(text, async (filters) => {
        assert.equal(filters.title, 'Echo');
        assert.equal(filters.language, language);
        assert.deepEqual(filters.artists, artist ? ['Alice'] : []);
        assert.equal(filters.album, album ? 'North' : undefined);
        return ['match'];
      });
      assert.deepEqual(result?.songs, ['match']);
    }
  }
  assert.equal(calls.length, 0);
});

it('leaves language collections and conflicting qualifiers out of the named-track shortcut', () => {
  assert.equal(trackRequest('Play Hindi songs by Alice'), null);
  assert.equal(trackRequest('Play romantic in Hindi'), null);
  assert.equal(trackRequest('Play Tamil'), null);
  assert.equal(trackRequest('Play Hindi Echo in Tamil'), null);
  assert.equal(trackRequest('Play Hindi Echo by Alice in Tamil'), null);
  assert.equal(trackRequest('Play Echo from Hindi Medium')?.filters.album, 'Hindi Medium');
});
