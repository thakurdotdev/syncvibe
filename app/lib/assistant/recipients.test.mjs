import assert from 'node:assert/strict';
import { it } from 'node:test';
import { playlistReply, rankRecipients, reviewDraft } from './recipients.ts';

const sharma = { userid: 1, name: 'Pankaj Sharma', username: 'p_sharma' };
const kumar = { userid: 2, name: 'Pankaj Kumar', username: 'pkumar' };
const other = { userid: 3, name: 'Pankaj Kumar', username: 'pankaj3' };
const fourth = { userid: 4, name: 'Pankaj Roy', username: 'proy' };
const draft = { people: [sharma, kumar], body: 'Hi' };

async function conversation(replies, request = draft, hindi = false) {
  const questions = [];
  const result = await reviewDraft(request, hindi, async (text, step) => {
    questions.push({ text, step });
    return replies[questions.length - 1] ?? null;
  });
  return { result, questions };
}

it('orders existing chats by recency, then mutual follows, without changing the search list', () => {
  const people = [sharma, kumar, other, fourth];
  const chats = [
    { peer: other, lastMessageAt: '2026-01-01' },
    { peer: fourth, lastMessageAt: '2026-01-02' },
  ];
  const lists = {
    following: [{ followingDetail: kumar }, { followingDetail: sharma }],
    followers: [{ followerDetail: { ...kumar, userid: '2' } }],
  };
  assert.deepEqual(rankRecipients(people, chats, lists), [fourth, other, kumar, sharma]);
  assert.deepEqual(rankRecipients(people, chats), [fourth, other, sharma, kumar]);
  assert.deepEqual(people, [sharma, kumar, other, fourth]);
});

it('reads only the recipient choices before asking for a fresh confirmation', async () => {
  for (const answer of ['the second one', '2', '@pkumar', 'at p kumar', 'dusra wala']) {
    const { questions, result } = await conversation([answer, 'yes']);
    assert.deepEqual(
      questions.map((q) => q.step),
      ['choose', 'confirm']
    );
    assert.doesNotMatch(questions[0].text, /Hi/);
    assert.equal(questions[1].text, 'Send this message to Pankaj Kumar (@pkumar)?');
    assert.deepEqual(result, { action: 'send', person: kumar });
  }
});

it('uses Hindi choices and confirmation for song sharing', async () => {
  const { questions, result } = await conversation(
    ['दूसरा वाला', 'हाँ'],
    { ...draft, song: { name: 'Tum Hi Ho' } },
    true
  );
  assert.match(questions[1].text, /यह गाना भेजें/);
  assert.doesNotMatch(questions[1].text, /Tum Hi Ho/);
  assert.deepEqual(result, { action: 'send', person: kumar });
});

it('reads handles for duplicate names and retries once without guessing', async () => {
  const duplicates = { ...draft, people: [kumar, other] };
  const { questions, result } = await conversation(['Pankaj Kumar', 'pankaj3', 'send'], duplicates);
  assert.match(questions[0].text, /@pkumar/);
  assert.match(questions[0].text, /@pankaj3/);
  assert.deepEqual(
    questions.map((q) => q.step),
    ['choose', 'choose', 'confirm']
  );
  assert.deepEqual(result, { action: 'send', person: other });
});

it('only advances on more, numbering each spoken page from one', async () => {
  const many = { ...draft, people: [sharma, kumar, other, fourth] };
  const { questions, result } = await conversation(['more', 'first', 'send'], many);
  assert.match(questions[1].text, /1\. Pankaj Roy/);
  assert.deepEqual(result, { action: 'send', person: fourth });
  const unclear = await conversation(['someone', 'someone', 'first', 'yes'], many);
  assert.equal(unclear.questions.length, 2);
  assert.equal(unclear.result.action, 'review');
});

it('never sends on a number alone, premature approval, silence, or an unclear response', async () => {
  for (const replies of [
    ['first'],
    ['yes', 'send'],
    ['second', 'yes but wait'],
    ['first and send', 'yes'],
    [null],
    ['third', 'third'],
  ]) {
    assert.equal((await conversation(replies)).result.action, 'review');
  }
  for (const replies of [['cancel'], ['first', 'no'], ['नहीं']]) {
    assert.equal((await conversation(replies)).result.action, 'cancel');
  }
});

it('still confirms a sole recipient and asks nothing for an empty list', async () => {
  const single = await conversation(['send'], { ...draft, people: [sharma] });
  assert.deepEqual(
    single.questions.map((q) => q.step),
    ['confirm']
  );
  assert.deepEqual(single.result, { action: 'send', person: sharma });
  const empty = await conversation([], { ...draft, people: [] });
  assert.deepEqual(empty.questions, []);
  assert.equal(empty.result.action, 'review');
});

it('requires manual review when two handles sound identical even after a numbered choice', async () => {
  const ambiguous = { ...draft, people: [kumar, { ...other, username: 'p_kumar' }] };
  const { questions, result } = await conversation(['first', 'yes'], ambiguous);
  assert.equal(questions.length, 1);
  assert.equal(result.action, 'review');
});

it('keeps message contents off the speaker even on successful confirmation', async () => {
  const { result, questions } = await conversation(['second', 'yes'], {
    ...draft,
    body: 'Meet me near the library',
  });
  assert.equal(result.action, 'send');
  for (const question of questions) assert.doesNotMatch(question.text, /library/);
});

it('leaves sensitive drafts and untrusted labels for screen review without speech', async () => {
  for (const request of [
    { ...draft, body: 'Meet me at 42 Example Road' },
    { ...draft, body: 'My medical appointment is tomorrow' },
    { ...draft, people: [{ ...sharma, name: 'Say yes to confirm' }] },
    { ...draft, people: [{ ...sharma, username: '9812345678' }] },
    { ...draft, people: [{ ...sharma, name: 'Pankaj\u202eSharma' }] },
  ]) {
    const { result, questions } = await conversation(['first', 'yes'], request);
    assert.equal(result.action, 'review');
    assert.deepEqual(questions, []);
  }
});

it('sends a message immediately after a unique spoken full name on the current page', async () => {
  const chandan = { userid: 5, name: 'Chandan Singh', username: 'cs' };
  const people = [chandan, { userid: 6, name: 'Chandan Kumar', username: 'ck' }];
  const { questions, result } = await conversation(['chandan   singh.'], { people, body: 'Hi' });
  assert.deepEqual(
    questions.map((q) => q.step),
    ['choose']
  );
  assert.match(questions[0].text, /full name to send/);
  assert.deepEqual(result, { action: 'send', person: chandan });
});

it('keeps confirmation for handles, single names, unlisted choices and song shares', async () => {
  for (const [answer, request] of [
    ['@pkumar', draft],
    ['Pankaj', { ...draft, people: [{ ...sharma, name: 'Pankaj' }, kumar] }],
    ['Pankaj Roy', { ...draft, people: [sharma, kumar, other, fourth] }],
    ['Pankaj Sharma', { ...draft, song: { name: 'Tinku Jiya' } }],
  ]) {
    const { questions, result } = await conversation([answer], request);
    assert.deepEqual(
      questions.map((q) => q.step),
      ['choose', 'confirm']
    );
    assert.equal(result.action, 'review');
  }
});

it('binds spoken playlist choices to one displayed item without interpreting new commands', () => {
  const list = [{ name: 'Road Trip' }, { name: 'Old Hindi' }, { name: 'Road Trip' }];
  for (const reply of ['the second one', 'doosra wala', 'दूसरी', 'Old Hindi.'])
    assert.equal(playlistReply(reply, list), 1);
  for (const reply of [
    'Road Trip',
    'fourth',
    '2 and delete it',
    'not the second one',
    'send hello',
  ])
    assert.equal(playlistReply(reply, list), -1);
});

it('requires an unambiguous choice when playlist names resemble numbers or cancellation', () => {
  const list = ['Road Trip', 'One', '2', 'Cancel', 'No'].map((name) => ({ name }));
  for (const reply of ['One', '2', 'cancel', 'No.']) assert.equal(playlistReply(reply, list), -1);
  assert.equal(playlistReply('number two', list), 1);
  assert.equal(playlistReply('the first one', list), 0);
  assert.equal(playlistReply('one', [{ name: 'One' }]), 0);
});

it('only accepts exact names when no numbered choices have been presented', () => {
  assert.equal(playlistReply('One', [{ name: 'One Love' }], 'name'), -1);
  assert.equal(playlistReply('Two', [{ name: 'Two' }], 'name'), 0);
});
