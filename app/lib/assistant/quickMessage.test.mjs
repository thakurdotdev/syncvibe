import assert from 'node:assert/strict';
import { it } from 'node:test';
import { localCommand, quickMessageCommand, compareDictation } from './commands.ts';
import { assessSpeech } from './decision.ts';
import { latestRecipient, hasRecentReply, voiceSafeDraft } from './recipients.ts';

const quickMessage = (results) => {
  const command =
    assessSpeech(results, (a, b) => compareDictation(a.text, b.text)) === 'strong'
      ? quickMessageCommand(results[0].text)
      : null;
  return command && voiceSafeDraft({ people: [], body: command.body }) ? command : null;
};

const text = 'Send hello to Chandan Thakur.';
const first = { text, confidence: 0.95 };
it('accepts arbitrary dictation and keeps sensitive or ambiguous messages for review', () => {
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

it('keeps farewell dictation local and preserves the spoken message', () => {
  const request = 'send bye bye to chandan kumar';
  const expected = { kind: 'message', body: 'bye bye', recipient: 'chandan kumar' };
  for (const enabled of [true, false]) assert.deepEqual(localCommand(request, enabled), expected);
  const primary = { text: request, confidence: 0.95 };
  for (const body of ['bye bye', 'bye-bye', 'byebye']) {
    const alt = { text: 'Send ' + body + ' to Chandan Kumar.', confidence: 0.9 };
    assert.deepEqual(quickMessage([primary, alt]), expected);
    assert.equal(quickMessage([alt]).body, body);
  }
  for (const text of [
    'send bye bye to Chandan Singh',
    'send buy buy to Chandan Kumar',
    'send bye to Chandan Kumar',
    'send bye bye to Chandan Kumar?',
  ]) {
    assert.equal(quickMessage([primary, { text, confidence: 0.9 }]), null);
  }
  for (const body of ['bye', 'goodbye', 'good bye', 'बाय बाय'])
    assert.equal(quickMessageCommand('Send ' + body + ' to Chandan Kumar').body, body);
  assert.equal(quickMessageCommand('send bye bye to chandan'), null);
});

it('treats arbitrary message content as text and preserves internal prepositions', () => {
  for (const body of [
    'Bring the blue notebook when you come back',
    'I need to go to Delhi',
    'kal milte hain yaar',
    'तुम कैसे हो',
    'play the next song when I arrive',
    'I’ll bring snacks 🍕',
    'Why did you leave?',
  ]) {
    const request = 'Send ' + body + ' to Chandan Kumar';
    assert.deepEqual(quickMessage([{ text: request, confidence: 0.93 }]), {
      kind: 'message',
      body,
      recipient: 'Chandan Kumar',
    });
  }
});

it('uses a stable final transcript for one-shot sends without overriding disagreement', () => {
  const final = { text: 'Send bring the red bag to Chandan Kumar' };
  const quality = (results, partial = final.text) =>
    assessSpeech(results, (a, b) => compareDictation(a.text, b.text), partial);
  assert.equal(quality([final]), 'strong');
  assert.equal(quality([final], 'Send bring the red bag'), 'unscored');
  assert.equal(quality([{ ...final, confidence: 0.33 }]), 'weak');
  const changed = { text: 'Send bring the blue bag to Chandan Kumar' };
  assert.equal(quality([final, changed]), 'wording');
  assert.equal(
    quality([final, changed, { text: 'Send bring the red bag to Chandan Singh' }]),
    'conflict'
  );
  assert.equal(
    quality([
      { ...final, confidence: 0.95 },
      { ...changed, confidence: 0.79 },
    ]),
    'strong'
  );
  assert.equal(
    quality([
      { ...final, confidence: 0.95 },
      { ...changed, confidence: 0.91 },
    ]),
    'wording'
  );
  assert.equal(quality([final, { text: 'Cancel' }]), 'conflict');
  assert.equal(quality([]), 'weak');
});

it('accepts an owner plan only when the instruction, full name and literal body agree', () => {
  const message = { kind: 'message', recipient: 'Chandan Kumar', body: 'I am running late' };
  for (const text of [
    'Tell Chandan Kumar I am running late',
    'Please message Chandan Kumar that I am running late',
    'Chandan Kumar ko bolo I am running late',
  ]) {
    assert.deepEqual(quickMessageCommand(text, message), message);
  }
  for (const text of [
    'Do not tell Chandan Kumar I am running late',
    'Tell Chandan Kumar I am running late tomorrow?',
    'Tell Chandan Kumar I am running lately',
    'Tell Chandan Kumar I am running late because the train stopped',
    'Draft a message to Chandan Kumar that I am running late',
    'Tell Chandan Kumar and Priya I am running late',
    'Tell Chandan Kumar I am on time',
    'Send no I am running late to Chandan Kumar',
    'Tell Chandan Kumarson I am running late',
    'Chandan Kumar I am running late',
  ]) {
    assert.equal(quickMessageCommand(text, message), null, text);
  }
});

it('accepts stable moderate owner dictation only when alternatives agree', () => {
  const moderate = { text, confidence: 0.68 };
  const compare = (a, b) => compareDictation(a.text, b.text);
  const quality = (...others) => assessSpeech([moderate, ...others], compare, text, true);
  assert.equal(quality(), 'strong');
  assert.equal(assessSpeech([moderate], compare, text), 'ordinary');
  assert.equal(assessSpeech([moderate], compare, 'Send hello', true), 'ordinary');
  assert.equal(assessSpeech([{ text, confidence: 0.54 }], compare, text, true), 'weak');
  assert.equal(quality({ text: 'Send bye to Chandan Thakur', confidence: 0.67 }), 'wording');
  assert.equal(quality({ text: 'Send hello to Chandan Kumar', confidence: 0.65 }), 'conflict');
});

it('uses the owner tool’s literal body when local parsing includes the message introduction', () => {
  const message = { kind: 'message', recipient: 'Chandan Kumar', body: 'bring tea to work' };
  for (const request of [
    'Send a message saying bring tea to work to Chandan Kumar',
    'Send Chandan Kumar a message saying bring tea to work',
  ]) {
    assert.notDeepEqual(localCommand(request), message);
    assert.deepEqual(quickMessageCommand(request, message), message);
  }
  for (const request of [
    'Send never bring tea to work to Chandan Kumar',
    'Send please bring tea to work tomorrow to Chandan Kumar',
    'Send a message saying bring tea to work to Chandan Kumar Singh',
  ])
    assert.equal(quickMessageCommand(request, message), null);
});
