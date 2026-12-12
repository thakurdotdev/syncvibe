import { it } from 'node:test';
import assert from 'node:assert/strict';
import { parseMusic, validateSelection } from './music.logic';
import { resolveMusic } from './resolve.logic';
import { decodeFacets } from './groq.service';

it('combines artist, language, count and mood for a named playlist', () => {
  const plan = parseMusic(
    'Create a playlist called Midnight Love with 25 Hindi romantic songs by Arijit Singh and Atif Aslam and play it'
  );
  assert.deepEqual(plan?.artists, ['Arijit Singh', 'Atif Aslam']);
  assert.equal(plan?.playlist, 'Midnight Love');
  assert.equal(plan?.mood, 'romantic');
  assert.equal(plan?.language, 'hindi');
  assert.equal(plan?.limit, 25);
});
it('understands Hinglish and personal music', () => {
  assert.deepEqual(parseMusic('Arijit Singh ke sad gaane bajao')?.artists, ['Arijit Singh']);
  assert.equal(parseMusic('Play something based on my taste')?.personal, true);
  assert.equal(parseMusic('Play Tum Hi Ho')?.title, 'Tum Hi Ho');
});
it('rejects invalid filters and unsupported requests', () => {
  for (const value of [
    {},
    { artists: ['%'] },
    { mood: 'bad' },
    { title: 'Hi', limit: 51 },
    { artists: ['a'], personal: true },
  ])
    assert.equal(validateSelection(value), null);
  assert.equal(parseMusic('Send hi to Pankaj'), null);
});
it('uses no AI for successful commands', async () => {
  const result = await resolveMusic(
    'Play Arijit Singh romantic music',
    async () => [1],
    async () => assert.fail()
  );
  assert.deepEqual(result?.songs, [1]);
});
it('limits retries to one and preserves original filters and action', async () => {
  let calls = 0;
  const result = await resolveMusic(
    'Play Arijith Singh romantic music',
    async () => {
      calls++;
      return [];
    },
    async () => ({ artists: ['Arijit Singh'], limit: 50, playlist: 'oops' })
  );
  assert.equal(calls, 2);
  assert.equal(result?.filters.playlist, undefined);
  assert.equal(result?.filters.mood, 'romantic');
  assert.equal(result?.filters.limit, 20);
});

it('keeps the song title separate from the singer', () => {
  const plan = parseMusic('Play Tum Hi Ho by Arijit Singh');
  assert.equal(plan?.title, 'Tum Hi Ho');
  assert.deepEqual(plan?.artists, ['Arijit Singh']);
  assert.equal(plan?.limit, 1);
});

it('preserves an explicit listening history window', () => {
  const plan = parseMusic(
    "Play Hindi songs by Arijit Singh that I haven't heard in the last 30 days"
  );
  assert.equal(plan?.excludeRecentDays, 30);
  assert.deepEqual(plan?.artists, ['Arijit Singh']);
});

it('uses personal recommendations for a named mix without filters', () => {
  const mix = parseMusic('Make a playlist called Midnight Love and play it.');
  assert.equal(mix?.playlist, 'Midnight Love');
  assert.equal(mix?.personal, true);
});

it('resolves spoken quantities locally across English, Hinglish and Hindi', async () => {
  for (const [text, artist] of [
    ['Please put on ten romantic Hindi tracks sung by Arijit Singh', 'Arijit Singh'],
    ['Arijit Singh ke das romantic Hindi gaane bajao', 'Arijit Singh'],
    ['अरिजीत सिंह के दस रोमांटिक हिंदी गाने बजाओ', 'अरिजीत सिंह'],
    ['Play १० Hindi romantic songs by Arijit Singh', 'Arijit Singh'],
  ]) {
    const result = await resolveMusic(
      text!,
      async (filters) => [filters.limit],
      async () => assert.fail()
    );
    assert.deepEqual(result?.songs, [10]);
    assert.deepEqual(result?.filters.artists, [artist]);
    assert.equal(result?.filters.mood, 'romantic');
    assert.equal(result?.filters.language, 'hindi');
  }
});

it('keeps numbers and prepositions in names and separates history from quantity', () => {
  for (const title of ['One', '7 Rings', 'In The End', 'Summer of 69'])
    assert.equal(parseMusic('Play ' + title)?.title, title);
  assert.deepEqual(parseMusic('Play One Direction songs')?.artists, ['One Direction']);
  const plan = parseMusic(
    'Make a playlist called Room 10 with twenty-five Hindi songs I have not played in the last thirty days'
  );
  assert.equal(plan?.playlist, 'Room 10');
  assert.equal(plan?.excludeRecentDays, 30);
  assert.equal(plan?.limit, 25);
});

it('rejects unsupported constraints before calling the provider or database', async () => {
  for (const text of [
    'Play zero Hindi songs',
    'Play fifty-one Hindi songs',
    'Play 51 romantic songs',
    'Play Hindi songs without Arijit',
    'Play Hindi or Punjabi songs',
    'Send ten songs to Pankaj',
    'Play Hindi songs I have not heard in the last 366 days',
  ]) {
    assert.equal(
      await resolveMusic(
        text,
        async () => assert.fail(),
        async () => assert.fail()
      ),
      null,
      text
    );
  }
});

it('sends only the description and keeps action and constraints on the server', async () => {
  let calls = 0,
    searches = 0;
  const result = await resolveMusic(
    'Make a playlist called Room 10 with ten Hindi songs for a rainy evening that I have not heard in the last seven days and play it',
    async () => {
      searches++;
      return [];
    },
    async (query, correction) => {
      calls++;
      assert.equal(correction, false);
      assert.equal(query, 'Hindi songs for a rainy evening');
      return {
        artists: [],
        mood: 'chill',
        language: 'english',
        playlist: 'Oops',
        limit: 4,
        excludeRecentDays: 1,
      };
    }
  );
  assert.equal(calls, 1);
  assert.equal(searches, 1);
  assert.equal(result?.filters.limit, 10);
  assert.equal(result?.filters.playlist, 'Room 10');
  assert.equal(result?.filters.language, 'hindi');
  assert.equal(result?.filters.mood, 'chill');
  assert.equal(result?.filters.excludeRecentDays, 7);
});

it('does not invent artists or silently drop named singers', async () => {
  const fail = async () => assert.fail();
  assert.equal(
    await resolveMusic('Play songs for a rainy evening', fail, async () => ({
      artists: ['Invented'],
    })),
    null
  );
  assert.equal(
    await resolveMusic('Play songs by Arijit for a rainy evening', fail, async () => ({
      artists: [],
      mood: 'chill',
    })),
    null
  );
  assert.equal(await resolveMusic('Play songs for a rainy evening', fail), null);
});

it('keeps the original empty result on refusal, outage, or unrelated correction', async () => {
  for (const suggest of [
    async () => null,
    async () => {
      throw new Error('timeout');
    },
    async () => ({ artists: ['Other singer'] }),
  ]) {
    let searches = 0;
    const result = await resolveMusic(
      'Play ten romantic songs by Arijit Singh',
      async () => {
        searches++;
        return [];
      },
      suggest
    );
    assert.equal(searches, 1);
    assert.deepEqual(result?.songs, []);
  }
});
it('retries once for spelling without relaxing constraints', async () => {
  const result = await resolveMusic(
    'Play ten romantic Hindi songs by Arijith Singh',
    async (f) => (f.artists[0] === 'Arijit Singh' ? [1] : []),
    async (_, correction) => {
      assert.ok(correction);
      return { artists: ['Arijit Singh'], mood: 'sad', language: 'english' };
    }
  );
  assert.deepEqual(result?.songs, [1]);
  assert.equal(result?.filters.limit, 10);
  assert.equal(result?.filters.mood, 'romantic');
  assert.equal(result?.filters.language, 'hindi');
});
it('decodes only search fields from provider output', () => {
  const valid = { supported: true, artists: [], title: '', language: '', mood: 'chill' };
  for (const value of [
    'invalid',
    'null',
    '{}',
    JSON.stringify({ ...valid, supported: false }),
    JSON.stringify({ ...valid, artists: [1] }),
  ])
    assert.equal(decodeFacets(value), null);
  assert.deepEqual(decodeFacets(JSON.stringify({ ...valid, limit: 4, playlist: 'Oops' })), {
    artists: [],
    title: undefined,
    language: undefined,
    mood: 'chill',
  });
});

it('uses personal picks for a quantity without other filters', () => {
  const plan = parseMusic('Play ten songs');
  assert.equal(plan?.personal, true);
  assert.equal(plan?.limit, 10);
});

it('plays a bare artist name as a mix even when compilation titles match', async () => {
  const result = await resolveMusic(
    'Play Arijit Singh',
    async (filters, match) => {
      assert.equal(match, 'exactArtist');
      assert.deepEqual(filters.artists, ['Arijit Singh']);
      return [1, 2];
    },
    async () => assert.fail()
  );
  assert.equal(result?.filters.limit, 20);
  assert.equal(result?.filters.title, undefined);
  assert.deepEqual(result?.songs, [1, 2]);
});

it('keeps title playback and skips artist guessing with an explicit singer', async () => {
  for (const text of ['Play Tum Hi Ho', 'Play Tum Hi Ho by Arijit Singh']) {
    const result = await resolveMusic(text, async (filters, match) => {
      if (match === 'exactArtist') {
        assert.equal(text, 'Play Tum Hi Ho');
        return [];
      }
      assert.equal(filters.title, 'Tum Hi Ho');
      return [1];
    });
    assert.equal(result?.filters.limit, 1);
    assert.deepEqual(result?.songs, [1]);
  }
});
