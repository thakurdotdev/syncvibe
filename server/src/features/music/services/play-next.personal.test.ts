import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  spaceTracks,
  contextTaste,
  priorQueues,
  exposurePenalty,
  blockedTitlesOf,
  personalizePlayNext,
  steerPlayNext,
  type PastListen,
  type SteerCandidate,
} from './play-next.personal';

const NOW = new Date('2026-11-12T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);
const heard = (days: number, overrides: Partial<PastListen> = {}): PastListen => ({
  lastPlayedAt: daysAgo(days),
  playedCount: 1,
  skipCount: 0,
  ...overrides,
});
const songs = (...ids: string[]) => ids.map((songId) => ({ songId, name: `Song ${songId}` }));

const run = (
  candidates: Array<{ songId: string; name: string }>,
  history: Record<string, PastListen> = {},
  options: { disliked?: string[]; blockedTitles?: string[]; limit?: number } = {}
) =>
  personalizePlayNext({
    candidates,
    history: new Map(Object.entries(history)),
    dislikedIds: new Set(options.disliked ?? []),
    blockedTitles: new Set(options.blockedTitles ?? []),
    now: NOW,
    limit: options.limit ?? 20,
  });

describe('personalizePlayNext', () => {
  it('keeps the shared order for a listener with no history', () => {
    assert.deepEqual(run(songs('a', 'b', 'c')), ['a', 'b', 'c']);
  });

  it('puts unheard songs first and one familiar song in every fifth slot', () => {
    const result = run(songs('k1', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'), { k1: heard(30) });
    assert.deepEqual(result, ['n1', 'n2', 'n3', 'n4', 'k1', 'n5', 'n6']);
  });

  it('never returns disliked songs or other versions of them', () => {
    const result = run(
      [
        { songId: 'a', name: 'Tum Hi Ho' },
        { songId: 'b', name: 'Tum Hi Ho (Lofi)' },
        { songId: 'c', name: 'Other Song' },
      ],
      {},
      { disliked: ['a'], blockedTitles: [...blockedTitlesOf(['Tum Hi Ho'])] }
    );
    assert.deepEqual(result, ['c']);
  });

  it('drops songs the listener mostly skips', () => {
    assert.deepEqual(run(songs('a', 'b'), { a: heard(10, { skipCount: 2, playedCount: 2 }) }), [
      'b',
    ]);
  });

  it('only uses songs played in the last few days when nothing else is left', () => {
    const history = { r1: heard(0.1), r2: heard(1), old: heard(20) };
    assert.deepEqual(run(songs('r1', 'r2', 'old', 'n1'), history), ['n1', 'old', 'r2', 'r1']);
    assert.deepEqual(run(songs('r1', 'n1', 'n2'), history, { limit: 2 }), ['n1', 'n2']);
  });

  it('fills with familiar songs once the unheard ones run out', () => {
    const history = { k1: heard(10), k2: heard(20) };
    assert.deepEqual(run(songs('k1', 'k2', 'n1'), history), ['n1', 'k1', 'k2']);
  });
});

describe('blockedTitlesOf', () => {
  it('skips one-word titles, which many unrelated songs share', () => {
    assert.deepEqual(
      [...blockedTitlesOf(['Baarish', 'Tum Hi Ho - From "Aashiqui 2"'])],
      ['tum hi ho']
    );
  });
});

describe('steerPlayNext', () => {
  const candidate = (songId: string, singer: string, overrides: Partial<SteerCandidate> = {}) => ({
    songId,
    singer,
    album: '',
    mood: null,
    ...overrides,
  });
  const steerRun = (
    candidates: SteerCandidate[],
    options: Partial<Parameters<typeof steerPlayNext>[0]> = {}
  ) =>
    steerPlayNext({
      candidates,
      baseSingers: new Set(['arijit']),
      baseAlbum: '',
      skippedArtists: new Map(),
      finishedArtists: new Set(),
      ...options,
    });

  it('steers toward similar completed tracks without bringing deferred tracks forward', () => {
    const a = candidate('a', 'a', { sessionFit: -2 });
    const b = candidate('b', 'b', { sessionFit: 1 });
    assert.deepEqual(steerRun([a, b]), ['b', 'a']);
    const tracks = ['a', 'a', 'b'].map((name, id) => ({
      id: String(id),
      artist_map: { primary_artists: [{ name }] },
    }));
    assert.deepEqual(spaceTracks(tracks, new Set(['2'])), tracks);
  });

  it('lets taste break ties without promoting recent plays or repeatedly skipped artists', () => {
    const list = [
      candidate('a', 'x'),
      candidate('b', 'y', { affinity: 1 }),
      candidate('c', 'z', { affinity: 1, recent: true }),
    ];
    assert.deepEqual(steerRun(list, { finishedArtists: new Set(['z']) }), ['b', 'a', 'c']);
    assert.equal(steerRun(list, { skippedArtists: new Map([['y', 2]]) })[0], 'a');
  });

  it('keeps the order when nothing happened this session', () => {
    assert.deepEqual(steerRun([candidate('a', 'x'), candidate('b', 'y')]), ['a', 'b']);
  });

  it('moves an artist skipped twice to the end, but not one skipped once', () => {
    const list = [candidate('a', 'x'), candidate('b', 'y'), candidate('c', 'z')];
    assert.deepEqual(steerRun(list, { skippedArtists: new Map([['x', 2]]) }), ['b', 'c', 'a']);
    assert.deepEqual(steerRun(list, { skippedArtists: new Map([['x', 1]]) }), ['a', 'b', 'c']);
  });

  it('brings the playing singer forward for "more" and sends them back for "different"', () => {
    const list = [candidate('a', 'x'), candidate('b', 'arijit'), candidate('c', 'y')];
    assert.deepEqual(steerRun(list, { steer: 'more' }), ['b', 'a', 'c']);
    assert.deepEqual(steerRun(list, { steer: 'different' }), ['a', 'c', 'b']);
  });

  it('brings songs of the asked mood forward', () => {
    const list = [candidate('a', 'x'), candidate('b', 'y', { mood: 'sad' })];
    assert.deepEqual(steerRun(list, { steer: 'mood:sad' }), ['b', 'a']);
  });
});

it('uses completed repeat plays for familiar slots and suppresses repeated skips', () => {
  assert.deepEqual(
    run(songs('a', 'b', 'c'), {
      a: heard(10, { playedCount: 10, completionRate: 10 }),
      b: heard(12, { playedCount: 4, completionRate: 95 }),
      c: heard(14, { playedCount: 3, skipCount: 2 }),
    }),
    ['b', 'a']
  );
});
it('spaces actual primary artists and albums without losing tracks', () => {
  const tracks = ['A', 'A', 'B', 'C'].map((name, id) => ({
    id,
    artist_map: { primary_artists: [{ name }] },
    album_id: id === 3 ? 'other' : 'album',
  }));
  assert.deepEqual(
    spaceTracks(tracks).map((t) => t.id),
    [0, 3, 1, 2]
  );
});

it('limits taste to matching language and pool, increasing familiarity for loyal listeners', () => {
  const list = ['a', 'b', 'c', 'd', 'e', 'f'].map((songId) => ({
    ...heard(12, { playedCount: 4, completionRate: 90 }),
    songId,
    language: songId === 'd' ? 'english' : 'hindi',
    skipCount: songId === 'e' ? 3 : 0,
  }));
  const pool = new Set(['a', 'b', 'c', 'd', 'e']);
  const context = contextTaste(list, pool, 'Hindi');
  assert.deepEqual(
    context.local.map((x) => x.songId),
    ['a', 'b', 'c']
  );
  assert.equal(context.familiarShare, 0.5);
  assert.equal(contextTaste(list, new Set(['a']), 'hindi').familiarShare, 0.2);
  assert.deepEqual(
    personalizePlayNext({
      candidates: songs('1', '2', '3', 'a', 'b', 'c'),
      history: new Map(list.map((x) => [x.songId, x])),
      dislikedIds: new Set(),
      blockedTitles: new Set(),
      now: NOW,
      limit: 4,
      familiarShare: context.familiarShare,
    }),
    ['1', 'a', '2', 'b']
  );
});

it('rotates recent suggestions across seeds but ignores retries and expired queues', () => {
  const now = 10_000_000;
  const rows = ['a', 'b', 'c', 'd'].map((seed, i) => ({
    seed,
    ids: ['x', 'y'],
    at: i === 3 ? 0 : now,
  }));
  const history = priorQueues(rows, 'a', now);
  assert.equal(history.length, 2);
  assert.equal(exposurePenalty(history, 'x'), 12);
  assert.equal(exposurePenalty(history, 'y'), 6);
  assert.equal(exposurePenalty(history, 'unknown'), 0);
});

it('bridges large emotional jumps without changing the opener or moving deferred tracks up', () => {
  const tracks = ['start', 'loud', 'bridge', 'recent'].map((id) => ({ id }));
  const traits = new Map(
    tracks.map(({ id }) => [id, Array(9).fill(id === 'loud' ? 2 : id === 'bridge' ? 0.5 : 0)])
  );
  assert.deepEqual(
    spaceTracks(tracks, new Set(['recent']), traits).map((t) => t.id),
    ['start', 'bridge', 'loud', 'recent']
  );
});
it('saves alternatives for the tail when one artist dominates the queue', () => {
  const artists = ['A', 'B', 'C', 'A', 'A'];
  const tracks = artists.map((_, id) => ({ id }));
  assert.deepEqual(
    spaceTracks(tracks, new Set(), new Map(), (id) => artists[Number(id)]!).map(
      (t) => artists[t.id]
    ),
    ['A', 'B', 'A', 'C', 'A']
  );
});
