import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  pendingQuestion,
  questionFor,
  cancelsQuestion,
  failedMusicSearch,
  createSelectionStore,
  followUp,
  remember,
  recall,
  sameSelection,
} from './conversation.ts';

const music = {
  kind: 'music',
  songs: [{ id: 'a' }, { id: 'b' }],
  filters: {
    artists: ['Arijit Singh'],
    playlist: 'Earlier',
    limit: 10,
    likedOnly: true,
    excludeRecentDays: 7,
  },
  playRequested: true,
};
it('understands a sequence of scoped follow-ups', () => {
  for (const input of [
    'Only the romantic ones.',
    'Actually, just romantic songs',
    'Sirf romantic wale',
    'सिर्फ रोमांटिक गाने।',
  ])
    assert.deepEqual(followUp(input), {
      kind: 'refine',
      change: { field: 'mood', value: 'romantic' },
    });
  assert.deepEqual(followUp('Add some Shreya Ghoshal too.'), {
    kind: 'refine',
    change: { field: 'artist', value: 'Shreya Ghoshal' },
  });
  assert.deepEqual(followUp('Only Punjabi songs'), {
    kind: 'refine',
    change: { field: 'language', value: 'punjabi' },
  });
  assert.deepEqual(followUp('Only my liked songs'), {
    kind: 'refine',
    change: { field: 'likedOnly', value: true },
  });
  assert.deepEqual(followUp('Save these as Evening Vibes.'), {
    kind: 'save',
    name: 'Evening Vibes',
  });
  assert.deepEqual(followUp('Play it for 30 minutes.'), { kind: 'replay', minutes: 30 });
  assert.deepEqual(followUp('Start over'), { kind: 'forget' });
});
it('never turns unrelated commands or instructions into a save', () => {
  for (const text of [
    'Send Save these as Evening to Rahul',
    'Do not save these as Evening',
    'Play Tum Hi Ho',
    'Invite Sam',
    'Pause',
  ])
    assert.equal(followUp(text), null);
  for (const text of [
    'Save these as Fun and send to Rahul',
    'Save it as Fun then play it',
    'Play it for 0 minutes',
    'Add Sam to the room too',
  ])
    assert.equal(followUp(text)?.kind, 'invalid');
});
it('retains order and constraints without inheriting writes across turns, accounts or expiry', () => {
  const state = remember('alice', music, false, 'Evening', 1000);
  assert.equal(recall(state, 'bob', 1001), null);
  assert.equal(recall(state, 'alice', 601000), null);
  const last = recall(state, 'alice', 600999);
  assert.equal(last.music.preview, true);
  assert.equal(last.music.playRequested, undefined);
  assert.equal(last.music.filters.playlist, undefined);
  assert.equal(last.music.filters.excludeRecentDays, 7);
  assert.equal(last.savedAs, 'Evening');
  assert.deepEqual(last.music.songs, music.songs);
  assert.notEqual(last.music.songs, music.songs);
  assert.equal(music.filters.playlist, 'Earlier');
});
it('keeps playback position only for the same ordered selection', () => {
  const songs = music.songs;
  assert.ok(sameSelection(songs, [...songs, { id: 'recommended' }], 'b'));
  assert.ok(!sameSelection(songs, [...songs].reverse(), 'a'));
  assert.ok(!sameSelection(songs, songs, 'other'));
  assert.ok(!sameSelection(songs, [], null));
});

it('asks for a missing name and recognizes scoped Hindi and Hinglish requests', () => {
  assert.deepEqual(followUp('Save these'), { kind: 'needsName' });
  assert.deepEqual(followUp('Inko Evening Drive naam se save karo'), {
    kind: 'save',
    name: 'Evening Drive',
  });
  assert.deepEqual(followUp('इन्हें सफर नाम से सेव करो'), { kind: 'save', name: 'सफर' });
  assert.deepEqual(followUp('इसे 30 मिनट के लिए चलाओ'), { kind: 'replay', minutes: 30 });
  assert.deepEqual(followUp('Ise 20 minutes ke liye chalao'), { kind: 'replay', minutes: 20 });
  assert.equal(followUp("Save these as Drive but don't save yet").kind, 'invalid');
});

it('keeps one selection across screen visits until expiry, logout or explicit reset', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
  const session = createSelectionStore();
  session.save(remember('a', music, true));
  t.mock.timers.tick(599999);
  assert.equal(session.read('a').music.preview, false);
  assert.equal(session.read('b'), null);
  session.save(remember('a', music, false));
  t.mock.timers.tick(1);
  assert.equal(session.read('a').music.preview, true);
  t.mock.timers.tick(599999);
  assert.equal(session.read('a'), null);
  session.save(remember('a', music, true));
  session.clear();
  assert.equal(session.read('a'), null);
});

it('expires queue references independently and isolates them by account', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
  const session = createSelectionStore();
  const ref = { scope: 'local', itemId: 'i', songId: 'a', expires: 701000 };
  session.save(remember('a', music, true));
  session.rememberQueue('a', ref);
  assert.equal(session.queued('b'), undefined);
  t.mock.timers.tick(600001);
  assert.equal(session.read('a'), null);
  assert.equal(session.queued('a'), ref);
  t.mock.timers.tick(100000);
  assert.equal(session.queued('a'), undefined);
  session.rememberQueue('a', { ...ref, expires: 900000 });
  session.clear();
  assert.equal(session.queued('a'), undefined);
});

it('retains the source playlist across orb sessions without inheriting a write', () => {
  const memory = remember('a', { ...music, sourcePlaylistId: 43 }, true);
  assert.equal(recall(memory, 'a').music.sourcePlaylistId, 43);
  assert.equal(memory.music.filters.playlist, undefined);
});

it('resolves exact replays locally including their requested timer', () => {
  for (const request of ['Play it', 'Play these', 'play that mix'])
    assert.deepEqual(followUp(request), { kind: 'replay' });
  assert.deepEqual(followUp('Play it for 10 minutes'), { kind: 'replay', minutes: 10 });
  assert.equal(followUp('Play It Wasn’t Me'), null);
});
it('retains only the pending detail across retries for one account and one minute', () => {
  for (const detail of [
    { kind: 'clarify', topic: 'playlist', action: 'shuffle', destination: 'on laptop' },
    { kind: 'clarify', topic: 'music', play: false, filters: { language: 'hindi' } },
    { kind: 'choice', choice: { matches: [{ name: 'Evening' }] } },
    { kind: 'name', selection: remember('a', music, true) },
  ]) {
    const waiting = pendingQuestion('a', detail, 'Question', 1000);
    assert.equal(questionFor(waiting, 'b', 1001), undefined);
    assert.equal(questionFor(waiting, 'a', 2000), detail);
    assert.equal(questionFor(waiting, 'a', 60999), detail);
    assert.equal(questionFor(waiting, 'a', 61000), undefined);
  }
  for (const cancel of ['Cancel!', 'stop', 'never mind.', 'नहीं'])
    assert.ok(cancelsQuestion(cancel));
  assert.ok(!cancelsQuestion('No Tears Left To Cry'));
});
it('invalidates a failed new search without discarding a mix on a failed refinement', () => {
  assert.ok(failedMusicSearch(422, { reason: 'no_matches' }));
  assert.ok(failedMusicSearch(503, { searched: true }));
  assert.ok(failedMusicSearch(undefined, undefined, 'Play Sanam Re'));
  assert.ok(!failedMusicSearch(undefined, undefined, 'Play it'));
  assert.ok(!failedMusicSearch(503, undefined, 'Only Hindi songs'));
  assert.ok(!failedMusicSearch(422, { reason: 'unsupported', searched: false }));
  assert.ok(!failedMusicSearch(503, { message: 'Music search is unavailable.' }));
});
