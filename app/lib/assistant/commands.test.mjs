import assert from 'node:assert/strict';
import { it } from 'node:test';
import { localCommand } from './commands.ts';

it('keeps the message content verbatim even when it contains a player command', () => {
  assert.deepEqual(localCommand('Send Play next song to Pankaj'), {
    kind: 'message',
    body: 'Play next song',
    recipient: 'Pankaj',
  });
  assert.deepEqual(localCommand('Pankaj ko message karo kal milte hain'), {
    kind: 'message',
    body: 'kal milte hain',
    recipient: 'Pankaj',
  });
});
it('routes sharing separately from dictation', () => {
  assert.deepEqual(localCommand('Send this song to Pankaj'), {
    kind: 'share',
    recipient: 'Pankaj',
  });
});
it('keeps incomplete messaging and unknown dictation out of music search', () => {
  for (const input of [
    'Send private details',
    'Please message Rahul about this song',
    'पंकज को मैसेज भेजो',
    'secret note',
  ])
    assert.equal(localCommand(input)?.kind, 'invalid');
  assert.equal(localCommand('Play Arijit Singh romantic songs'), null);
});
it('recognizes controls and timers locally', () => {
  assert.deepEqual(localCommand('अगला गाना।'), { kind: 'control', action: 'next' });
  assert.deepEqual(localCommand('Set a sleep timer for 30 minutes'), {
    kind: 'timer',
    minutes: 30,
  });
});
