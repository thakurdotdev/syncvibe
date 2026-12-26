import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  artistWeights,
  discoveryScore,
  homeListens,
  homeDiscovery,
  routineSongs,
  dropKnownTitles,
  engagement,
  fuseRelated,
  pickFavourites,
  pickForDay,
  pickSeeds,
  type Listen,
  type Pick,
} from './recommendation.scoring';

const NOW = new Date('2026-11-11T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);

const listen = (overrides: Partial<Listen> = {}): Listen => ({
  songId: 'a',
  name: 'Song',
  artist: 'Artist',
  playedCount: 1,
  completionRate: 0,
  skipCount: 0,
  lastPlayedAt: NOW,
  ...overrides,
});

const pick = (songId: string, overrides: Partial<Pick<string>> = {}): Pick<string> => ({
  songId,
  name: songId,
  artist: `artist-${songId}`,
  score: 1,
  kind: 'new',
  song: songId,
  ...overrides,
});

describe('engagement', () => {
  it('rises with replays and full listens, falls with skips', () => {
    const once = engagement(listen());
    assert.ok(engagement(listen({ playedCount: 8 })) > once);
    assert.ok(engagement(listen({ completionRate: 95 })) > once);
    assert.ok(engagement(listen({ playedCount: 4, skipCount: 3 })) < once);
  });

  it('treats a missing completion rate as unknown, not as a skip', () => {
    assert.ok(
      engagement(listen({ completionRate: 0 })) > engagement(listen({ completionRate: 20 }))
    );
  });
});

describe('pickSeeds', () => {
  it('prefers recent listening over old listening', () => {
    const seeds = pickSeeds(
      [
        listen({ songId: 'old', artist: 'A', playedCount: 3, lastPlayedAt: daysAgo(120) }),
        listen({ songId: 'recent', artist: 'B', playedCount: 3, lastPlayedAt: daysAgo(1) }),
      ],
      NOW
    );
    assert.deepEqual(
      seeds.map((seed) => seed.songId),
      ['recent', 'old']
    );
    assert.equal(seeds[0]!.weight, 1);
    assert.ok(seeds[1]!.weight < 0.1);
  });

  it('leaves out songs that are always skipped and limits each artist', () => {
    const seeds = pickSeeds(
      [
        listen({ songId: 'skipped', artist: 'X', playedCount: 2, skipCount: 2 }),
        listen({ songId: 'a1', playedCount: 9 }),
        listen({ songId: 'a2', playedCount: 8 }),
        listen({ songId: 'a3', playedCount: 7 }),
        listen({ songId: 'b1', artist: 'Other' }),
      ],
      NOW
    );
    assert.deepEqual(
      seeds.map((seed) => seed.songId),
      ['a1', 'a2', 'b1']
    );
  });

  it('returns nothing for an empty history', () => {
    assert.deepEqual(pickSeeds([], NOW), []);
  });
});

describe('fuseRelated', () => {
  it('ranks a song related to several seeds above the top match of one', () => {
    const fused = fuseRelated(
      [
        { songId: 's1', weight: 1 },
        { songId: 's2', weight: 0.9 },
      ],
      new Map([
        ['s1', ['only-s1', 'x', 'shared']],
        ['s2', ['y', 'shared']],
      ]),
      new Set()
    );
    assert.equal(fused[0]!.songId, 'shared');
  });

  it('never returns a song the listener has played', () => {
    const fused = fuseRelated(
      [{ songId: 's1', weight: 1 }],
      new Map([['s1', ['heard', 'new']]]),
      new Set(['heard'])
    );
    assert.deepEqual(
      fused.map((item) => item.songId),
      ['new']
    );
  });
});

describe('pickFavourites', () => {
  it('keeps replayed songs that have been resting', () => {
    const favourites = pickFavourites(
      [
        listen({ songId: 'resting', playedCount: 6, lastPlayedAt: daysAgo(40) }),
        listen({ songId: 'in-rotation', playedCount: 6, lastPlayedAt: daysAgo(2) }),
        listen({ songId: 'played-once', lastPlayedAt: daysAgo(40) }),
      ],
      NOW
    );
    assert.deepEqual(
      favourites.map((item) => item.songId),
      ['resting']
    );
  });
});

describe('dropKnownTitles', () => {
  it('drops other versions of heard songs and repeats within the list', () => {
    const kept = dropKnownTitles(
      [
        { name: 'Kesariya (Lofi Flip)' },
        { name: 'Apna Bana Le' },
        { name: 'Apna Bana Le - Female Version' },
      ],
      ['Kesariya']
    );
    assert.deepEqual(kept, [{ name: 'Apna Bana Le' }]);
  });
});

describe('pickForDay', () => {
  const pool = Array.from({ length: 40 }, (_, i) => pick(`n${i}`, { score: 1 - i / 80 }));

  it('gives the same list all day and a different one the next day', () => {
    const today = pickForDay(pool, 12, '7:2026-11-11');
    assert.deepEqual(pickForDay(pool, 12, '7:2026-11-11'), today);
    assert.notDeepEqual(pickForDay(pool, 12, '7:2026-11-12'), today);
    assert.equal(today.length, 12);
  });

  it('shows strong songs more often than weak ones', () => {
    const uneven = [pick('strong', { score: 1 }), pick('weak', { score: 0.3 })];
    for (let day = 0; day < 30; day++) {
      assert.equal(pickForDay(uneven, 1, `7:${day}`)[0]!.songId, 'strong');
    }
  });

  it('limits each artist and mixes in a few favourites', () => {
    const mixed = [
      ...Array.from({ length: 10 }, (_, i) => pick(`same${i}`, { artist: 'One Artist' })),
      ...pool,
      ...Array.from({ length: 10 }, (_, i) => pick(`f${i}`, { kind: 'favourite' as const })),
    ];
    const list = pickForDay(mixed, 12, '7:2026-11-11');
    assert.equal(list.filter((item) => item.artist === 'One Artist').length, 2);
    assert.equal(list.filter((item) => item.kind === 'favourite').length, 3);
    assert.equal(list[0]!.kind, 'new');
  });

  it('fills with favourites when there are too few new songs', () => {
    const list = pickForDay(
      [pick('n'), ...Array.from({ length: 8 }, (_, i) => pick(`f${i}`, { kind: 'favourite' }))],
      6,
      'k'
    );
    assert.equal(list.length, 6);
    assert.equal(new Set(list.map((item) => item.songId)).size, 6);
  });
});

describe('likes', () => {
  it('make a liked song count more than one played a few times', () => {
    assert.ok(
      engagement(listen({ liked: true, playedCount: 0 })) > engagement(listen({ playedCount: 6 }))
    );
  });

  it('keep a liked song as a seed even when it was skipped', () => {
    const seeds = pickSeeds([listen({ songId: 'liked', liked: true, skipCount: 3 })], NOW);
    assert.deepEqual(
      seeds.map((seed) => seed.songId),
      ['liked']
    );
  });
});

describe('fuseRelated reasons', () => {
  it('credits the seed that did most to bring a song in', () => {
    const fused = fuseRelated(
      [
        { songId: 'strong', weight: 1 },
        { songId: 'weak', weight: 0.2 },
      ],
      new Map([
        ['strong', ['x', 'y', 'shared']],
        ['weak', ['shared']],
      ]),
      new Set()
    );
    assert.equal(fused.find((item) => item.songId === 'shared')!.seedId, 'strong');
  });
});

describe('artistWeights', () => {
  it('gives the most played artist 1 and leaves out mostly skipped songs', () => {
    const weights = artistWeights(
      [
        listen({ songId: 'a', artist: 'Arijit Singh', playedCount: 8 }),
        listen({ songId: 'b', artist: 'KK', playedCount: 2 }),
        listen({ songId: 'c', artist: 'Skipped', playedCount: 2, skipCount: 2 }),
      ],
      NOW
    );
    assert.equal(weights.get('arijit singh'), 1);
    assert.ok((weights.get('kk') ?? 0) < 1);
    assert.equal(weights.has('skipped'), false);
  });
});

describe('Picked for you', () => {
  it('ignores starts, brief samples and frequent skips but keeps likes and substantial listens', () => {
    const signals = [
      { ...listen({ songId: 'opened' }), totalPlayTime: 0 },
      { ...listen({ songId: 'sample', playedCount: 5 }), totalPlayTime: 8 },
      { ...listen({ songId: 'skipped', playedCount: 5, skipCount: 3 }), totalPlayTime: 120 },
      { ...listen({ songId: 'liked', liked: true, playedCount: 0 }), totalPlayTime: 0 },
      { ...listen({ songId: 'short', completionRate: 92 }), totalPlayTime: 23 },
      { ...listen({ songId: 'replayed', playedCount: 10 }), totalPlayTime: 88 },
      { ...listen({ songId: 'legacy', playedCount: 4 }), totalPlayTime: null },
    ];
    assert.deepEqual(
      homeListens(signals).map((x) => [x.songId, x.playedCount]),
      [
        ['liked', 0],
        ['short', 1],
        ['replayed', 2],
        ['legacy', 4],
      ]
    );
  });

  it('requires another signal for distant neighbours and rewards familiar artists', () => {
    const items = fuseRelated(
      [
        { songId: 'one', weight: 1 },
        { songId: 'two', weight: 1 },
      ],
      new Map([
        ['one', ['a', 'b', 'c', 'd', 'd', 'shared']],
        ['two', ['e', 'f', 'g', 'shared']],
      ]),
      new Set()
    );
    const distant = items.find((x) => x.songId === 'd')!;
    const shared = items.find((x) => x.songId === 'shared')!;
    assert.equal(discoveryScore(distant, 0, false), 0);
    assert.ok(discoveryScore(shared, 0, false) > 0);
    assert.ok(discoveryScore(distant, 1, false) > distant.score);
    assert.ok(discoveryScore(distant, 0, true) > distant.score);
  });

  it('keeps a single seed from filling three of the five visible slots', () => {
    const fromOne = Array.from({ length: 10 }, (_, i) => pick('a' + i, { source: 'one' }));
    const others = ['two', 'three', 'four', 'five'].map((source) =>
      pick(source, { source, score: 0.8 })
    );
    for (let day = 0; day < 30; day++) {
      const visible = pickForDay([...fromOne, ...others], 12, String(day)).slice(0, 5);
      assert.equal(new Set(visible.map((x) => x.source)).size, 5);
      assert.equal(pickForDay(fromOne, 12, String(day)).length, 2);
    }
  });

  it('keeps a strong result ahead of a noticeably weaker one across daily rotation', () => {
    for (let day = 0; day < 60; day++)
      assert.equal(
        pickForDay([pick('strong'), pick('weaker', { score: 0.8 })], 5, String(day))[0]?.songId,
        'strong'
      );
  });
});

describe('home discovery', () => {
  it('recognizes repeated clock windows across midnight, not a binge or scattered days', () => {
    const events = (songId: string, hours: number[]) =>
      hours.map((hour, i) => ({ songId, startedAt: new Date(Date.UTC(2026, 9, 1 + i, hour)) }));
    assert.deepEqual(
      [
        ...routineSongs([
          ...events('regular', [23, 24, 23, 24, 12]),
          ...events('varied', [1, 5, 9, 13, 17]),
          ...events('sparse', [7, 7, 7]),
          ...Array(20).fill({ songId: 'loop', startedAt: NOW }),
        ]),
      ],
      ['regular']
    );
  });
  it('keeps routine plays for favourites while reducing discovery influence, except for likes', () => {
    const repeated = listen({ playedCount: 80, completionRate: 100, lastPlayedAt: daysAgo(15) });
    const other = listen({
      songId: 'b',
      name: 'Other',
      completionRate: 100,
      lastPlayedAt: daysAgo(15),
    });
    const rank = (a: Listen) => homeDiscovery([a, other], NOW, new Map(), new Set(['a'])).seeds;
    assert.equal(rank(repeated)[0]?.songId, 'b');
    assert.equal(rank({ ...repeated, liked: true })[0]?.songId, 'a');
    assert.equal(pickFavourites([repeated, other], NOW)[0]?.songId, 'a');
  });
  it('rewards distinct songs across artists in a mood over unlimited repeats of one song', () => {
    const loop = listen({ playedCount: 1000, completionRate: 100 });
    const tracks = Array.from({ length: 20 }, (_, i) =>
      listen({
        songId: String(i),
        name: 'Title ' + i,
        artist: 'Artist ' + i,
        completionRate: 100,
        playedCount: 2,
      })
    );
    const moods = new Map(tracks.map((t) => [t.songId, 'shared']));
    const { seeds, weights } = homeDiscovery([loop, ...tracks], NOW, moods, new Set());
    assert.ok(!seeds.some((s) => s.songId === 'a'));
    assert.equal(weights.size, 0);
  });
  it('requires different titles for artist affinity and ignores routine-only evidence', () => {
    const a = listen({ playedCount: 100 });
    const b = listen({ songId: 'b', name: 'Second' });
    const affinity = (tracks: Listen[], routine: string[] = []) =>
      homeDiscovery(tracks, NOW, new Map(), new Set(routine)).weights.size;
    assert.equal(affinity([a, { ...a, songId: 'copy' }]), 0);
    assert.equal(affinity([a, b], ['a']), 0);
    assert.equal(affinity([a, b]), 1);
  });
});
