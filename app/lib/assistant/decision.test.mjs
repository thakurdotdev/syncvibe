import assert from 'node:assert/strict';
import { it } from 'node:test';
import { assessSpeech, decide } from './decision.ts';
import { exactDraftRecipient, reviewDraft } from './recipients.ts';
import { localCommand, samePlaybackControl, titleAlternatives } from './commands.ts';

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
const music = { kind: 'music', autoplay: true, playbackOnly: false };
const direct = [
  'device',
  'queue',
  'control',
  'timer',
  'now_playing',
  'retry',
  'sequence',
  'routine',
  'followUp',
];
const rooms = ['host_room', 'invite', 'cohost', 'create_room', 'saved_rooms'];
it('uncertainty blocks automatic actions', () => {
  for (const quality of ['weak', 'conflict'])
    for (const action of [quick, music, ...[...direct, ...rooms].map((kind) => ({ kind }))]) {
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

it('keeps the top transcript editable when hidden alternatives disagree', () => {
  const first = { text: 'Send bring the red bag to Chandan Kumar', confidence: 0.94 };
  for (const other of [
    'Send bring the blue bag to Chandan Kumar',
    'Send bring the red bag to Chandan Singh',
    'Cancel',
  ]) {
    const quality = assessSpeech([first, { text: other }]);
    assert.equal(quality, 'conflict');
    assert.equal(decide(quality, quick).mode, 'clarify');
    assert.equal(decide(quality, draft).mode, 'review');
  }
  assert.equal(decide('weak', draft).mode, 'review');
  assert.equal(assessSpeech([first, { text: ' ' }]), 'strong');
});

it('reads uncertain wording only for one exact safe recipient and waits for explicit consent', async () => {
  assert.equal(decide('wording', quick).mode, 'clarify');
  assert.equal(decide('wording', draft).mode, 'review');
  assert.equal(decide('wording', { ...draft, exact: true, voiceSafe: false }).mode, 'review');
  assert.equal(decide('wording', { ...draft, exact: true }).mode, 'ask');
  const message = { people: [{ name: 'Chandan Kumar' }], body: 'Bring the red bag' };
  for (const [answer, action] of [
    ['yes', 'send'],
    ['no', 'cancel'],
    [null, 'review'],
    ['yes but wait', 'review'],
  ]) {
    const result = await reviewDraft(
      message,
      false,
      async (question, step) => {
        assert.equal(step, 'confirm');
        assert.match(question, /Bring the red bag.*Chandan Kumar/);
        return answer;
      },
      true
    );
    assert.equal(result.action, action);
  }
});

it('accepts only harmless variants of the same exact playback control', () => {
  const assess = (...texts) =>
    assessSpeech(
      texts.map((text) => ({ text })),
      (a, b) => samePlaybackControl(a.text, b.text)
    );
  assert.equal(assess('Pause', 'Paws.', 'Please pause music'), 'unscored');
  assert.equal(assess('Skip', 'Next track please'), 'unscored');
  for (const other of [
    'Play',
    'do not pause',
    'Send pause to Mira',
    'pause and skip',
    'cancel sleep timer',
    'pause in room',
  ]) {
    assert.equal(assess('Pause', 'Paws', other), 'conflict');
  }
  assert.equal(assess('Paws', 'Pause'), 'conflict');
  assert.equal(assess('sleep timer 5 minutes', 'sleep timer 50 minutes'), 'conflict');
});

it('previews resolved music on Android uncertainty without authorizing extra actions', () => {
  const text = 'play Achi Lagti Ho';
  for (const results of [
    [{ text, confidence: 0.3 }],
    [{ text }, { text: 'play अच्छी लगती हो' }],
    [{ text }, { text: text + '?' }],
  ]) {
    const input = assessSpeech(results, (a, b) => titleAlternatives([a, b]).length > 0, text);
    assert.ok(input === 'weak' || input === 'conflict');
    const play = { ...music, playbackOnly: true };
    assert.equal(decide(input, play).mode, 'review');
    assert.equal(decide(input, { ...play, autoplay: false }).mode, 'review');
    assert.equal(decide(input, music).mode, 'clarify');
    assert.equal(decide(input, quick).mode, 'clarify');
  }
});

it('uses familiarity only as ordinary playback evidence and preserves competing speech', () => {
  const song = 'play Tum Hi Ho';
  const first = { text: song, confidence: 0.38 };
  const assess = (rest = [], partial = song) =>
    assessSpeech([first, ...rest], undefined, partial, true, true);
  assert.equal(assess(), 'ordinary');
  assert.equal(assess([], 'play something else'), 'weak');
  assert.equal(assess([{ text: 'cancel', confidence: 0.31 }]), 'conflict');
  assert.equal(assessSpeech([first], undefined, song, true), 'weak');
  assert.equal(
    assessSpeech([{ text: song, confidence: NaN }], undefined, song, true, true),
    'weak'
  );
});
