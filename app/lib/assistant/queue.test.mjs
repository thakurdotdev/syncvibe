import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  queueCommand,
  planQueue,
  moveAfterCurrent,
  assertSameQueue,
  verifyQueueEdit,
  referencedSong,
} from './queue.ts';

const song = (id, name, artist = 'Arijit Singh') => ({
  id,
  name,
  artist_map: { primary_artists: [{ name: artist }] },
  download_url: [{ link: 'audio' }],
});
const current = song('a', 'Now');
const sanam = song('s', 'Sanam Re');
const items = [current, song('b', 'First'), song('c', 'Second'), sanam].map((song) => ({
  id: 'item-' + song.id,
  song,
}));
const upcoming = items.slice(1);
const noSearch = () => assert.fail('unexpected catalog lookup');
const resolve = (text, list = upcoming, ref, search = noSearch) =>
  planQueue(queueCommand(text), list, current, ref, search);
it('understands next placement without hijacking skip, ordinary playback or message commands', async () => {
  for (const text of [
    'add sanam re in next queue',
    'Play Sanam Re next',
    'queue Sanam Re up next',
    'Play next Sanam Re',
    'Sanam Re ko next lagao',
    'Please move Sanam Re to next queue.',
  ]) {
    assert.deepEqual(
      await resolve(text),
      { operation: 'move', song: sanam, itemId: 'item-s' },
      text
    );
  }
  for (const text of [
    'next',
    'next song',
    'play next song',
    'Play Sanam Re',
    'Send play next to Rahul',
    'Play romantic Hindi songs',
  ])
    assert.equal(queueCommand(text), null, text);
});
it('adds a catalog match without starting playback, and distinguishes appending', async () => {
  for (const [text, expected] of [
    ['Add Sanam Re in next queue', 'next'],
    ['Add Sanam Re to my queue', 'append'],
  ]) {
    const plan = await resolve(text, [], undefined, async (q) => {
      assert.equal(q, 'Sanam Re');
      return [song('x', 'Sanam Re Remix'), sanam];
    });
    assert.equal(plan.operation, expected);
    assert.equal(plan.song, sanam);
  }
  await assert.rejects(
    resolve('Play Sanam Re next', [], undefined, async () => [song('x', 'Sanam Re Remix')]),
    /exact/
  );
  await assert.rejects(resolve('Add Sanam Re to queue'), /already/);
});
it('targets only upcoming items, by position, name or one preview', async () => {
  for (const text of [
    'delete next song from queue',
    'Remove the next track',
    'agla gaana hata do',
  ]) {
    assert.deepEqual(await resolve(text), {
      operation: 'remove',
      itemId: 'item-b',
      song: items[1].song,
    });
  }
  assert.equal((await resolve('move the third song to next')).itemId, 'item-s');
  assert.equal((await resolve('remove song number 2 from the queue')).itemId, 'item-c');
  assert.equal((await resolve('remove Sanam Re from queue')).itemId, 'item-s');
  assert.equal((await resolve('move this song to next queue', [], sanam)).operation, 'next');
  await assert.rejects(resolve('move this song to next queue'), /Which song/);
  await assert.rejects(resolve('remove next song', []), /no next/);
  await assert.rejects(resolve('move Sanam Re to next', []), /upcoming/);
  await assert.rejects(resolve('move song 1 to next'), /already next/);
  await assert.rejects(resolve('remove song 8 from queue'), /empty/);
});
it('avoids ambiguous titles and requires an explicit artist or position', async () => {
  const list = [...upcoming, { id: 'item-other', song: song('other', 'Sanam Re', 'Other') }];
  await assert.rejects(resolve('remove Sanam Re from queue', list), /Several/);
  assert.equal((await resolve('move Sanam Re by Arijit Singh to next', list)).itemId, 'item-s');
  for (const text of [
    'delete all from queue',
    'move this and remove next',
    'add Sanam Re and delete all in next queue',
    'remove everything from queue',
  ])
    assert.equal(queueCommand(text), 'invalid', text);
});
it('preserves the shared queue and identity when moving from either side of the current song', () => {
  assert.deepEqual(moveAfterCurrent(items, 'item-b', 'item-s'), [
    'item-a',
    'item-b',
    'item-s',
    'item-c',
  ]);
  assert.deepEqual(moveAfterCurrent(items, 'item-c', 'item-a'), [
    'item-b',
    'item-c',
    'item-a',
    'item-s',
  ]);
  assert.throws(() => moveAfterCurrent(items, 'item-c', 'gone'), /changed/);
  assert.throws(() => moveAfterCurrent(items, 'item-c', 'item-c'), /changed/);
});

const view = { source: 'room', groupId: 'room1', current: items[0], revision: 1, upcoming };
it('refuses stale searches after a skip, reorder, room change or player handoff', () => {
  assert.doesNotThrow(() => assertSameQueue(view, { ...view }));
  for (const patch of [
    { current: items[1] },
    { revision: 2 },
    { source: 'shared' },
    { groupId: 'room2' },
  ]) {
    assert.throws(() => assertSameQueue(view, { ...view, ...patch }), /changed/);
  }
});
it('binds a follow-up to the confirmed item and room, never a replacement or expired reference', async () => {
  const before = { ...view, upcoming: upcoming.slice(0, 2) };
  const append = await resolve('add Sanam Re to queue', before.upcoming, undefined, async () => [
    sanam,
  ]);
  const ref = verifyQueueEdit(before, view, append, 500);
  assert.equal(referencedSong(view, ref, 400), sanam);
  assert.equal(
    (await resolve('move this song to next queue', upcoming, referencedSong(view, ref, 400)))
      .itemId,
    'item-s'
  );
  assert.equal(referencedSong(view, ref, 501), undefined);
  assert.equal(referencedSong({ ...view, groupId: 'room2' }, ref, 400), undefined);
  assert.equal(
    referencedSong({ ...view, upcoming: [{ id: 'another', song: sanam }] }, ref, 400),
    undefined
  );
});
it('does not report success for ignored changes or a new current song', async () => {
  const remove = await resolve('delete next song from queue');
  const move = await resolve('move Sanam Re to next');
  assert.throws(() => verifyQueueEdit(view, view, remove, 500), /confirm/);
  assert.throws(() => verifyQueueEdit(view, view, move, 500), /confirm/);
  assert.throws(
    () =>
      verifyQueueEdit(
        view,
        { ...view, current: items[1], upcoming: upcoming.slice(1) },
        remove,
        500
      ),
    /confirm/
  );
  assert.equal(
    verifyQueueEdit(view, { ...view, upcoming: upcoming.slice(1) }, remove, 500),
    undefined
  );
  assert.equal(
    verifyQueueEdit(view, { ...view, upcoming: [items[3], items[1], items[2]] }, move, 500).itemId,
    'item-s'
  );
});
