import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hostCommand, guestSelection } from './host.ts';

test('understands a room, guests and shared music in one utterance', () => {
  assert.deepEqual(
    hostCommand('Start a Friday Night room, invite Pankaj and Rahul, and play music we all enjoy.'),
    { name: 'Friday Night', names: ['Pankaj', 'Rahul'] }
  );
  assert.deepEqual(
    hostCommand(
      'Please create a room called Weekend and invite Asha, रवि, and Jo then play songs everyone likes'
    ),
    { name: 'Weekend', names: ['Asha', 'रवि', 'Jo'] }
  );
  assert.equal(hostCommand('Start a room called Weekend'), null);
});
test('rejects open-ended, duplicate and conditional instructions', () => {
  for (const guests of [
    'everyone',
    'Asha or Jo',
    'Asha and asha',
    'Jo but not Bob',
    'Asha and then send hi',
    'A,B,C,D,E,F,G,H',
  ]) {
    assert.equal(
      hostCommand('Start a Club room invite ' + guests + ' and play music for us'),
      'invalid',
      guests
    );
  }
});
test('every reviewed name needs its own selected account', () => {
  const guests = [{ people: [{ userid: 3 }, { userid: 5 }] }, { people: [{ userid: 3 }] }];
  assert.equal(guestSelection(guests, [-1, 0]), null);
  assert.equal(guestSelection(guests, [0, 0]), null);
  assert.deepEqual(guestSelection(guests, [1, 0]), [5, 3]);
});
