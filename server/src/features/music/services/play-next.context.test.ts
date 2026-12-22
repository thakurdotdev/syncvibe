import { it } from 'node:test';
import assert from 'node:assert/strict';
import {
  acousticCopy,
  hasAcousticCopy,
  composition,
  clusterFit,
  localTaste,
  inferLanguage,
} from './play-next.context';
import { spaceTracks } from './play-next.personal';

it('requires independent language consensus and abstains on conflicting sources', () => {
  const a = ['a', 'A', 'a', 'unknown'],
    b = ['b', 'b', 'b'];
  assert.equal(inferLanguage({ album: a }), undefined);
  assert.equal(inferLanguage({ album: a, artist: a, editor: b }), undefined);
  assert.equal(inferLanguage({ album: a, artist: a, editor: ['b', 'a'] }), 'a');
  assert.equal(inferLanguage({ album: a, editor: ['a', 'a', 'b'] }), undefined);
});

it('learns preferences from nearby plays only, with skips and language isolation', () => {
  const listen = {
    playedCount: 4,
    completionRate: 90,
    lastPlayedAt: new Date(),
    skipCount: 0,
    language: 'a',
  };
  const history = new Map([['x', listen]]);
  const links = new Map([['x', 0.95]]);
  const score = () => localTaste('y', 'a', links, history);
  assert.ok(score() > 0);
  assert.equal(localTaste('y', 'b', links, history), 0);
  assert.equal(localTaste('y', 'a', new Map([['x', 0.81]]), history), 0);
  history.set('x', { ...listen, skipCount: 4 });
  assert.ok(score() < 0);
  assert.ok(
    localTaste('x', 'a', links, new Map([['x', { ...listen, playedCount: 0, liked: true }]])) > 0
  );
});

it('groups instrumentals by mutual neighbors and sound, missing evidence stays neutral', () => {
  const a = new Map([
    ['x', 0.9],
    ['y', 0.92],
  ]);
  const t = Array(9).fill(0);
  assert.ok(clusterFit(a, a, t, t) > clusterFit(a, new Map(), t, t));
  assert.ok(clusterFit(a, new Map(), t, Array(9).fill(2)) < 0);
  assert.equal(clusterFit(a, a, t, undefined), 0);
});

it('separates compositions from arrangements and requires title evidence for acoustic duplicates', () => {
  assert.equal(
    composition('Quartz Main Theme (Piano Version)'),
    composition('Quartz Theme x Silver Sky')
  );
  assert.notEqual(composition('Main Silver Sky'), composition('Silver Sky'));
  assert.notEqual(composition('Quartz Theme'), composition('Quartz Finale'));
  assert.ok(acousticCopy('Silver Sky', 'Silver Sky Revisited', 0.99));
  assert.ok(!acousticCopy('Silver Sky', 'Silver Lake', 0.99));
  assert.ok(!acousticCopy('Silver Sky', 'Silver Sky Revisited', 0.87));
});
it('uses the opening sound to break equally smooth transitions without losing tracks', () => {
  const tracks = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const v = new Map([
    ['a', Array(9).fill(0)],
    ['b', Array(9).fill(0.5)],
    ['c', Array(9).fill(1)],
    ['d', Array(9).fill(0)],
  ]);
  const order = spaceTracks(tracks, new Set(), v).map((x) => x.id);
  assert.deepEqual(order, ['a', 'b', 'd', 'c']);
});
it('accepts strong editorial corroboration but never an artist guess alone', () => {
  const artist = [...Array(12).fill('a'), ...Array(8).fill('b')];
  assert.equal(inferLanguage({ artist, editor: Array(24).fill('a') }), 'a');
  assert.equal(inferLanguage({ artist, editor: Array(24).fill('b') }), undefined);
});
it('detects a one-way audio match in either queue order and supports alternate title fields', () => {
  const first = { id: 'one', title: 'Crystal River' },
    second = { id: 'two', name: 'Crystal River Extended' };
  const index = new Map([['one', { neighbors: new Map([['two', 0.99]]) }]]);
  assert.ok(hasAcousticCopy(first, [second], index));
  assert.ok(hasAcousticCopy(second, [first], index));
  assert.ok(!hasAcousticCopy({ ...second, name: 'Other Work' }, [first], index));
});
