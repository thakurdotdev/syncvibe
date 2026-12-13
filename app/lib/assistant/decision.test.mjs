import assert from 'node:assert/strict';
import { it } from 'node:test';
import { assessSpeech, decide } from './decision.ts';
import { exactDraftRecipient, reviewDraft } from './recipients.ts';
import { localCommand, titleAlternatives } from './commands.ts';

const text = 'Pause';
const speech = (confidence, ...others) => assessSpeech([{ text, confidence }, ...others]);
it('treats absent scores differently from weak or malformed scores', () => {
  assert.equal(assessSpeech([]), 'weak');
  assert.equal(speech(null), 'unscored');
  for (const score of [0, 0.54, NaN, Infinity, -1, 1.1]) assert.equal(speech(score), 'weak');
  assert.equal(speech(0.55), 'ordinary');
  assert.equal(speech(0.799), 'ordinary');
  assert.equal(speech(0.8), 'strong');
});
it('recognizes competing requests, ignores weak runners-up and tolerates formatting', () => {
  assert.equal(speech(0.9, { text: 'pause!', confidence: 0.89 }), 'strong');
  assert.equal(speech(0.9, { text: 'Play', confidence: 0.7 }), 'conflict');
  assert.equal(speech(0.9, { text: 'Play', confidence: 0.3 }), 'strong');
  assert.equal(speech(0.9, { text: 'Play' }), 'conflict');
  assert.equal(speech(undefined, { text: 'Play' }), 'conflict');
});
it('only exempts matching title variants, even with a third candidate', () => {
  const results = [
    { text: 'Play Chana Meriya by Arijit Singh', confidence: 0.9 },
    { text: 'Play Channa Mereya by Arijit Singh', confidence: 0.84 },
  ];
  const sameTitle = (a, b) => titleAlternatives([a, b]).length > 0;
  assert.equal(assessSpeech(results, sameTitle), 'strong');
  for (const alternative of [
    'Play Channa Mereya by KK',
    'Cancel',
    'Send hello to Chandan Thakur',
  ]) {
    assert.equal(
      assessSpeech([...results, { text: alternative, confidence: 0.83 }], sameTitle),
      'conflict'
    );
  }
});
const quick = { kind: 'quickMessage', familiar: true, verified: true };
const draft = { kind: 'draft', multiple: false, voiceSafe: true, exact: false };
const music = { kind: 'music', autoplay: true };
const direct = [
  'device',
  'queue',
  'request',
  'control',
  'timer',
  'now_playing',
  'retry',
  'sequence',
  'routine',
  'followUp',
];
const rooms = ['host_room', 'invite', 'cohost', 'create_room', 'saved_rooms'];
it('uncertainty takes precedence over every automatic action and review path', () => {
  for (const quality of ['weak', 'conflict'])
    for (const action of [
      quick,
      draft,
      music,
      ...[...direct, ...rooms].map((kind) => ({ kind })),
    ]) {
      assert.deepEqual(decide(quality, action), { mode: 'clarify', reason: quality });
    }
});
it('requires every independent check for direct messaging', () => {
  for (const quality of ['typed', 'unscored', 'ordinary', 'strong'])
    for (const familiar of [true, false])
      for (const verified of [true, false]) {
        assert.equal(
          decide(quality, { ...quick, familiar, verified }).mode,
          quality === 'strong' && familiar && verified ? 'execute' : 'review'
        );
      }
});
it('routes normal drafts to the right question, keeping private drafts on screen', () => {
  assert.equal(decide('typed', draft).mode, 'review');
  assert.equal(decide('strong', { ...draft, voiceSafe: false }).mode, 'review');
  assert.equal(decide('ordinary', draft).reason, 'confirm-message');
  assert.equal(decide('strong', { ...draft, multiple: true }).reason, 'choose-recipient');
});
it('preserves previews, room review and normal playback and fails closed for unknown actions', () => {
  for (const input of ['typed', 'strong', 'ordinary', 'unscored']) {
    for (const kind of rooms) assert.equal(decide(input, { kind }).mode, 'review');
    for (const kind of direct) assert.equal(decide(input, { kind }).mode, 'execute');
    assert.equal(decide(input, music).mode, 'execute');
    assert.equal(decide(input, { ...music, autoplay: false }).mode, 'review');
    assert.equal(decide(input, { kind: 'future-action' }).mode, 'review');
  }
});

it('uses an exact full name to skip the choice only, and still requires confirmation', async () => {
  const person = { name: 'Chandan Thakur', username: 'ct', userid: 8 };
  const people = [{ name: 'Chandan Thakur Singh', userid: 9 }, person];
  const message = { people, body: 'Meet me later' };
  const command = localCommand('Send Meet me later to Chandan Thakur');
  const exact = exactDraftRecipient(command, message);
  assert.equal(exact, person);
  const action = { ...draft, multiple: true, exact: !!exact };
  assert.equal(decide('strong', action).reason, 'confirm-message');
  assert.equal(decide('ordinary', action).reason, 'choose-recipient');
  const questions = [];
  const result = await reviewDraft(
    { ...message, people: [exact] },
    false,
    async (question, step) => {
      questions.push(step);
      assert.match(question, /Chandan Thakur/);
      return 'cancel';
    }
  );
  assert.deepEqual(questions, ['confirm']);
  assert.equal(result.action, 'cancel');
  for (const other of ['Chandan Thakur', 'Chandan-Thakur']) {
    assert.equal(
      exactDraftRecipient(command, { ...message, people: [person, { name: other, userid: 10 }] }),
      undefined
    );
  }
  assert.equal(exactDraftRecipient(command, { ...message, body: 'Different' }), undefined);
  assert.equal(exactDraftRecipient(null, message), undefined);
  assert.equal(
    exactDraftRecipient(localCommand('Send Meet me later to Chandan'), {
      ...message,
      people: [{ name: 'Chandan' }],
    }),
    undefined
  );
});
