import { it } from 'node:test';
import assert from 'node:assert/strict';
import { rankTitles } from './title.logic';

const matches = (query: string, ...names: string[]) =>
  rankTitles(query, names, (name) => name).map((row) => row.song);
it('ranks exact titles, soundtrack labels and a single speech spelling variation', () => {
  assert.deepEqual(matches('Tinku Jiya', 'Tinku Jia (Remix)', 'Ye Dil Deewana', 'Tinku Jia'), [
    'Tinku Jia',
    'Tinku Jia (Remix)',
  ]);
  assert.deepEqual(matches('tinku jia', 'Tinku Jiya', 'Tinku Jia (From Film)', 'Tinku Jia'), [
    'Tinku Jia',
    'Tinku Jia (From Film)',
    'Tinku Jiya',
  ]);
  assert.deepEqual(matches('Tum Hi Hoo', 'Tum Hi Ho'), ['Tum Hi Ho']);
  assert.deepEqual(matches('Dil-Se!', 'Dil Se'), ['Dil Se']);
});
it('rejects conflicting guesses, short lookalikes, partial words and unrelated matches', () => {
  assert.deepEqual(matches('Tinku Jiya', 'Tinku Jia', 'Tinku Jina'), []);
  assert.deepEqual(matches('One', 'Once', 'Someone', 'One Day'), []);
  assert.deepEqual(matches('Tinku Jiya', 'Ye Dil Deewana', 'Tinku Jiya Another Song'), []);
});
