import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  checkTextLocally,
  clearModerationMemoryCache,
  isValidUsernameFormat,
  moderateText,
  moderateTexts,
  type ModerationCache,
} from './moderation';

const createFakeCache = () => {
  const store = new Map<string, unknown>();
  let gets = 0;
  let sets = 0;
  const cacheStore: ModerationCache = {
    async get<T>(key: string) {
      gets++;
      return store.has(key) ? (store.get(key) as T) : null;
    },
    async set(key: string, value: unknown) {
      sets++;
      store.set(key, value);
      return true;
    },
  };
  return {
    cacheStore,
    store,
    stats: () => ({ gets, sets }),
  };
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('moderation local rules', () => {
  beforeEach(() => clearModerationMemoryCache());

  it('allows normal names, bios, and harmless substrings (Scunthorpe)', () => {
    assert.equal(checkTextLocally({ field: 'name', value: 'Aarav Sharma' }).allowed, true);
    assert.equal(checkTextLocally({ field: 'name', value: 'Ashit Verma' }).allowed, true);
    assert.equal(checkTextLocally({ field: 'username', value: 'classic_bass.99' }).allowed, true);
    assert.equal(
      checkTextLocally({ field: 'bio', value: 'Cocktail lover, assistant editor, Scunthorpe' })
        .allowed,
      true
    );
    assert.equal(
      checkTextLocally({ field: 'room name', value: 'Killer Late Night Mix' }).allowed,
      true
    );
    assert.equal(
      checkTextLocally({ field: 'playlist name', value: 'Documenting My Sussex Trip' }).allowed,
      true
    );
  });

  it('blocks reserved usernames and SyncVibe impersonation', () => {
    for (const value of ['admin', 'A.d.m.i.n', 'support', 'syncvibe', 'syncvibe_official']) {
      const result = checkTextLocally({ field: 'username', value });
      assert.equal(result.allowed, false, value);
      assert.equal(result.reason, 'reserved');
      assert.equal(result.message, "That username isn't available");
    }
  });

  it('validates username format without blocking valid legacy characters', () => {
    assert.equal(isValidUsernameFormat('aarav_01.s-h'), true);
    assert.equal(isValidUsernameFormat('a'), false);
    assert.equal(isValidUsernameFormat('two..dots'), false);
    assert.equal(isValidUsernameFormat('has space'), false);
    assert.equal(isValidUsernameFormat('bad@name'), false);
    assert.equal(isValidUsernameFormat('x'.repeat(51)), false);
  });

  it('catches Hindi/Hinglish slang, spelling variants, and Devanagari script', () => {
    const samples = [
      { field: 'name' as const, value: 'Gulabi chuche' },
      { field: 'name' as const, value: 'chucha' },
      { field: 'name' as const, value: 'choocha' },
      { field: 'name' as const, value: 'chucho' },
      { field: 'name' as const, value: 'चूचा' },
      { field: 'name' as const, value: 'chooche' },
      { field: 'name' as const, value: 'choochiyan' },
      { field: 'name' as const, value: 'gaandu' },
      { field: 'name' as const, value: 'maderchod' },
      { field: 'name' as const, value: 'behen ke lode' },
      { field: 'name' as const, value: 'bhosdiwala' },
      { field: 'username' as const, value: 'lawda_king' },
      { field: 'username' as const, value: 'bhadva_99' },
      { field: 'room name' as const, value: 'phuddi gang' },
      { field: 'playlist name' as const, value: 'चूचे' },
      { field: 'name' as const, value: 'मादरचोद' },
      { field: 'bio' as const, value: 'chootiya vibes' },
      { field: 'name' as const, value: 'jhaantu' },
      { field: 'name' as const, value: 'chinal' },
      { field: 'name' as const, value: 'randi' },
      { field: 'name' as const, value: 'bhsdk' },
      { field: 'name' as const, value: 'chutad' },
      { field: 'name' as const, value: 'penchod' },
      { field: 'name' as const, value: 'hawasi' },
      { field: 'username' as const, value: 'terimaaki' },
      { field: 'room name' as const, value: 'teri maa ki' },
      { field: 'playlist name' as const, value: 'मुट्ठ मार' },
      { field: 'name' as const, value: 'मादरचोद१२३' },
      { field: 'name' as const, value: 'रंडीx' },
      { field: 'name' as const, value: 'xरंडी' },
      { field: 'playlist name' as const, value: 'चूतTV' },
      { field: 'playlist name' as const, value: 'चूत१२३' },
      { field: 'room name' as const, value: 'चूचीtv' },
      { field: 'name' as const, value: 'रंडीबाज' },
      { field: 'name' as const, value: 'चूतमार' },
      { field: 'name' as const, value: 'गांडमार' },
      { field: 'name' as const, value: 'लंडचूस' },
      { field: 'name' as const, value: 'चुदाईकर' },
      { field: 'name' as const, value: 'la uda' },
      { field: 'username' as const, value: 'l.a.u.d.a' },
      { field: 'username' as const, value: 'g.a.n.d.u' },
      { field: 'name' as const, value: 'cho du' },
      { field: 'name' as const, value: 'ch odu' },
      { field: 'name' as const, value: 'rand wa' },
      { field: 'name' as const, value: 'lul li' },
      { field: 'username' as const, value: 'c.h.u.c.h.a' },
      { field: 'name' as const, value: 'i am g.a.n.d.u' },
      { field: 'username' as const, value: 'p.e.n.i.s' },
      { field: 'username' as const, value: 's.h.i.t' },
    ];
    for (const sample of samples) {
      const result = checkTextLocally(sample);
      assert.equal(result.allowed, false, sample.value);
      assert.equal(result.reason, 'profanity', sample.value);
    }
  });

  it('keeps benign Indian names and English words allowed', () => {
    const allowed = [
      { field: 'name' as const, value: 'Rahul Gandhi' },
      { field: 'name' as const, value: 'Mint Chutney' },
      { field: 'name' as const, value: 'Foodie Lover' },
      { field: 'name' as const, value: 'Andrew Tate' },
      { field: 'name' as const, value: 'Brandi Clark' },
      { field: 'name' as const, value: 'Randhir Kapoor' },
      { field: 'name' as const, value: 'MC Stan Mix' },
      { field: 'name' as const, value: 'Chudail Vibes' },
      { field: 'name' as const, value: 'Jhatka Beats' },
      { field: 'name' as const, value: 'ChuChu Kids' },
      { field: 'name' as const, value: 'Muthu Krishnan' },
      { field: 'name' as const, value: 'Bundi Palace' },
      { field: 'name' as const, value: 'Launde Lapate' },
      { field: 'name' as const, value: 'Chakka Jam' },
      { field: 'name' as const, value: 'Pani Puri' },
      { field: 'name' as const, value: 'Duniya Hila De' },
      { field: 'name' as const, value: 'Harshad Dalal' },
      { field: 'name' as const, value: 'Madhuri Dixit' },
      { field: 'name' as const, value: 'Claude' },
      { field: 'name' as const, value: 'Claudia' },
      { field: 'playlist name' as const, value: 'Melodic Beats' },
      { field: 'playlist name' as const, value: 'Cloud Atlas' },
      { field: 'playlist name' as const, value: 'Reload All' },
      { field: 'room name' as const, value: 'Hello Dude' },
      { field: 'playlist name' as const, value: 'Big And Up' },
      { field: 'playlist name' as const, value: 'Open Chorus' },
      { field: 'playlist name' as const, value: 'Cloud Update' },
      { field: 'playlist name' as const, value: 'मुट्ठी भर सपने' },
      { field: 'playlist name' as const, value: 'Pikachu Channel' },
      { field: 'playlist name' as const, value: 'Pikachu Chill' },
      { field: 'playlist name' as const, value: 'Pikachu Check' },
      { field: 'bio' as const, value: 'My pen is blue.' },
    ];
    for (const sample of allowed) {
      assert.equal(checkTextLocally(sample).allowed, true, sample.value);
    }
  });

  it('catches obfuscated profanity, leetspeak, zero-width chars, and repeated letters', () => {
    const samples = [
      { field: 'name' as const, value: 'f.u.c.k you' },
      { field: 'name' as const, value: 'fu\u200Bck' },
      { field: 'name' as const, value: 'fuuuuuck' },
      { field: 'username' as const, value: 'x_p0rn_king' },
      { field: 'room name' as const, value: 'm4d4rch0d zone' },
      { field: 'playlist name' as const, value: 'sh1t vibes' },
    ];
    for (const sample of samples) {
      const result = checkTextLocally(sample);
      assert.equal(result.allowed, false, sample.value);
      assert.equal(result.reason, 'profanity');
      assert.ok(!result.message?.toLowerCase().includes('fuck'));
    }
  });
});

describe('moderation OpenAI integration & caching', () => {
  beforeEach(() => clearModerationMemoryCache());

  it('batches cache misses into one OpenAI request and caches both clean and flagged results', async () => {
    const fakeCache = createFakeCache();
    let fetchCalls = 0;
    let lastInput: Array<{ type: string; text: string }> = [];

    const fetchFn: typeof fetch = async (_url, init) => {
      fetchCalls++;
      const parsed = JSON.parse(String(init?.body)) as {
        model: string;
        input: Array<{ type: string; text: string }>;
      };
      assert.equal(parsed.model, 'omni-moderation-latest');
      lastInput = parsed.input;
      return jsonResponse({
        results: parsed.input.map((entry) =>
          entry.text === 'NSFW phrase'
            ? { flagged: true, category_scores: { sexual: 0.92 } }
            : { flagged: false, category_scores: { sexual: 0.01 } }
        ),
      });
    };

    const first = await moderateTexts(
      [
        { field: 'name', value: 'Pankaj' },
        { field: 'username', value: 'pankaj' }, // duplicate normalized (mode=strict) -> deduped
        { field: 'bio', value: 'NSFW phrase' },
      ],
      { apiKey: 'test-key', cacheStore: fakeCache.cacheStore, fetchFn }
    );
    assert.equal(first.allowed, false);
    assert.equal(first.field, 'bio');
    assert.equal(first.reason, 'openai');
    assert.equal(fetchCalls, 1);
    assert.equal(lastInput.length, 2);
    assert.equal(fakeCache.stats().sets, 2);

    // Repeating hits the in-memory cache without another fetch or Redis read.
    const second = await moderateTexts(
      [
        { field: 'name', value: 'pankaj' },
        { field: 'bio', value: 'nsfw phrase' },
      ],
      { apiKey: 'test-key', cacheStore: fakeCache.cacheStore, fetchFn }
    );
    assert.equal(second.allowed, false);
    assert.equal(second.field, 'bio');
    assert.equal(fetchCalls, 1);
    assert.equal(fakeCache.stats().gets, 2); // only from the first call

    // Clearing memory cache still hits Redis without calling OpenAI.
    clearModerationMemoryCache();
    const third = await moderateText(
      { field: 'bio', value: 'NSFW phrase' },
      { apiKey: 'test-key', cacheStore: fakeCache.cacheStore, fetchFn }
    );
    assert.equal(third.allowed, false);
    assert.equal(fetchCalls, 1);
    assert.equal(fakeCache.stats().gets, 3);
  });

  it('allows song-themed violence below the relaxed threshold', async () => {
    const fakeCache = createFakeCache();
    const fetchFn: typeof fetch = async () =>
      jsonResponse({
        results: [{ flagged: true, category_scores: { violence: 0.65, sexual: 0.01 } }],
      });

    const result = await moderateText(
      { field: 'playlist name', value: 'Killer Beats' },
      { apiKey: 'test-key', cacheStore: fakeCache.cacheStore, fetchFn }
    );
    assert.equal(result.allowed, true);
  });

  it('fails open on HTTP 429 or network errors and does not cache the failure', async () => {
    const fakeCache = createFakeCache();
    let attempt = 0;
    const fetchFn: typeof fetch = async () => {
      attempt++;
      if (attempt === 1) return jsonResponse({ error: 'rate limited' }, 429);
      return jsonResponse({
        results: [{ flagged: true, category_scores: { hate: 0.9 } }],
      });
    };

    const first = await moderateText(
      { field: 'room name', value: 'Some subtle slur' },
      { apiKey: 'test-key', cacheStore: fakeCache.cacheStore, fetchFn }
    );
    assert.equal(first.allowed, true);
    assert.equal(fakeCache.stats().sets, 0);

    const second = await moderateText(
      { field: 'room name', value: 'Some subtle slur' },
      { apiKey: 'test-key', cacheStore: fakeCache.cacheStore, fetchFn }
    );
    assert.equal(second.allowed, false);
    assert.equal(attempt, 2);
  });

  it('skips OpenAI when no API key is configured while still enforcing local rules', async () => {
    const fakeCache = createFakeCache();
    let fetchCalls = 0;
    const fetchFn: typeof fetch = async () => {
      fetchCalls++;
      return jsonResponse({});
    };

    assert.equal(
      (
        await moderateText(
          { field: 'name', value: 'Clean Name' },
          { apiKey: null, cacheStore: fakeCache.cacheStore, fetchFn }
        )
      ).allowed,
      true
    );
    assert.equal(
      (
        await moderateText(
          { field: 'username', value: 'admin' },
          { apiKey: null, cacheStore: fakeCache.cacheStore, fetchFn }
        )
      ).allowed,
      false
    );
    assert.equal(fetchCalls, 0);
  });
});
