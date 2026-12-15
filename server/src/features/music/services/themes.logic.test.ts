import { test } from 'node:test';
import assert from 'node:assert/strict';
import { affinity, nearestThemes, themeKeys, themesOf, unitVector } from './themes.logic';

test('matches phrases across scripts and keeps the leading intent', () => {
  for (const text of [
    'तेरे बिना बारिश की रात',
    'tere bina baarish raat',
    'missing someone on a rainy night',
  ])
    assert.deepEqual(themesOf(text), ['longing', 'rain', 'night']);
  assert.deepEqual(themesOf('moving on after a breakup'), ['healing', 'heartbreak']);
  assert.deepEqual(themesOf('loving someone who doesn’t love you back'), ['unrequited']);
  assert.deepEqual(themesOf('train to the nightclub'), []);
  assert.deepEqual(themesOf('घर की याद'), ['home']);
});

test('normalizes finite nonzero vectors and abstains on ambiguous themes', () => {
  for (const invalid of [[], [1], [0, 0], [Infinity, 3], ['1', 0], null])
    assert.equal(unitVector(invalid), null);
  assert.deepEqual(unitVector([3, 4]), [0.6, 0.8]);
  const same = themeKeys.map(() => [0, 1]);
  assert.deepEqual(nearestThemes([0, 1], same), []);
  same[themeKeys.indexOf('home')] = [1, 0];
  assert.deepEqual(nearestThemes([1, 0], same), ['home']);
});

test('missing lyrics have no effect, incompatible models cannot be compared', () => {
  const seed = { themes: ['home'] as ['home'], embedding: [1, 0], version: 'A' };
  assert.equal(affinity(seed, { ...seed, themes: [], embedding: null }), 0);
  assert.equal(affinity(seed, { ...seed, themes: [], version: 'B' }), 0);
  assert.equal(affinity(seed, { ...seed, themes: [], embedding: [1, 0, 0] }), 0);
  assert.equal(affinity(seed, { ...seed, themes: [] }), 1);
  assert.ok(affinity(seed, { ...seed, themes: ['home', 'hope'], embedding: null }) > 0.6);
});
