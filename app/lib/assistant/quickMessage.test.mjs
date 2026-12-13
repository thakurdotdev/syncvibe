import assert from 'node:assert/strict';
import { it } from 'node:test';
import { quickMessageCommand } from './commands.ts';
import { assessSpeech } from './decision.ts';
import { latestRecipient, hasRecentReply } from './recipients.ts';

const quickMessage = (results) =>
  assessSpeech(results) === 'strong' ? quickMessageCommand(results[0].text) : null;

const text = 'Send hello to Chandan Thakur.';
const first = { text, confidence: 0.95 };
it('only skips review for clear literal greetings and everyday phrases', () => {
  assert.deepEqual(quickMessage([first]), {
    kind: 'message',
    recipient: 'Chandan Thakur',
    body: 'hello',
  });
  for (const request of [
    'Send Thanks to Chandan Thakur',
    'Chandan Thakur ko bhejo on my way',
    'चंदन ठाकुर को भेजो नमस्ते',
  ]) {
    assert.ok(quickMessage([{ text: request, confidence: 0.9 }]), request);
  }
  for (const request of [
    'Send hello to Chandan',
    'Send this song to Chandan Thakur',
    'Send hello to Chandan Thakur?',
    'Send 123 to Chandan Thakur',
    'Send hello and delete to Chandan Thakur',
    'Send hello to Chandan Thakur and Rahul',
    'Send my hospital results to Chandan Thakur',
  ]) {
    assert.equal(quickMessage([{ text: request, confidence: 1 }]), null, request);
  }
});
it('requires strong recognition and agreement on both name and body', () => {
  assert.equal(quickMessage([{ text }]), null);
  assert.equal(quickMessage([{ text, confidence: 0.5 }]), null);
  for (const alt of ['Send hello to Chandan Kumar', 'Send bye to Chandan Thakur']) {
    assert.equal(quickMessage([first, { text: alt, confidence: 0.9 }]), null);
  }
  assert.ok(quickMessage([first, { text: text.toLowerCase(), confidence: 0.9 }]));
});
const now = Date.parse('2026-10-03');
const peer = { name: 'Chandan Thakur', userid: 2 };
const latest = { id: 5, peer, lastMessageAt: '2026-10-02', lastMessage: { id: 10 } };
const older = {
  ...latest,
  id: 6,
  peer: { ...peer, userid: 3 },
  lastMessageAt: '2026-10-01',
  pinnedAt: '2026-10-03',
};
const choose = (...chats) => latestRecipient('chandan thakur', chats, now);
it('resolves namesakes by actual latest message, ignoring pins and partial matches', () => {
  assert.equal(
    choose(older, latest, { ...latest, peer: { name: 'Chandan Thakur Singh' } }),
    latest
  );
  assert.equal(choose(older, { ...latest, lastMessageAt: older.lastMessageAt }), null);
  for (const patch of [
    { archived: true },
    { blocked: true },
    { lastMessage: null },
    { lastMessageAt: 'bad' },
  ])
    assert.equal(choose(older, { ...latest, ...patch }), null);
  assert.equal(choose({ ...latest, lastMessageAt: '2025-01-01' }), null);
});
it('incoming, pending, old and cleared messages cannot establish a familiar chat', () => {
  const sent = { id: 8, senderId: 1, conversationId: 5, type: 'text', createdAt: '2026-10-01' };
  assert.ok(hasRecentReply(latest, [sent], 1, now));
  for (const patch of [
    { senderId: 2 },
    { id: null },
    { conversationId: 6 },
    { createdAt: '2024-01-01' },
    { type: 'room' },
  ])
    assert.equal(hasRecentReply(latest, [{ ...sent, ...patch }], 1, now), false);
  assert.equal(hasRecentReply({ ...latest, clearedMessageId: 8 }, [sent], 1, now), false);
});
