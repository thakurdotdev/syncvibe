import assert from 'node:assert/strict';
import { it } from 'node:test';
import { autoPlaylist, confirmation, localCommand } from './commands.ts';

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

it('requires an explicit fresh send instruction', () => {
  for (const text of ['Send it.', 'भेजो', 'send']) assert.equal(confirmation(text), 'send');
  for (const text of [null, '', 'yes', 'do not send', 'send hi to Rahul', 'send it later'])
    assert.equal(confirmation(text), 'unknown');
  assert.equal(confirmation('Cancel'), 'cancel');
});

it('only auto-saves a playlist on an explicit combined request', () => {
  assert.ok(autoPlaylist('Make a playlist called Midnight Love and play it.'));
  assert.ok(!autoPlaylist('Play romantic songs'));
  assert.ok(!autoPlaylist('Make a playlist called Midnight Love'));
});

it('routes polite playback requests while keeping messages local', () => {
  assert.equal(localCommand('Please put on ten romantic Hindi tracks sung by Arijit Singh'), null);
  assert.equal(localCommand('Can you play Tum Hi Ho'), null);
  assert.deepEqual(localCommand('Please send play music to Pankaj'), { kind: 'invalid' });
  assert.ok(autoPlaylist('Please make a playlist called Midnight and play it'));
});
