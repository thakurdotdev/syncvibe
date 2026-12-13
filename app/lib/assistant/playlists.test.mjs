import assert from 'node:assert/strict';
import { it } from 'node:test';
import { playlistCommand, matchPlaylists, playlistTracks, rankPlaylists } from './playlists.ts';
import { spokenChoiceIndex } from './recipients.ts';
import { decide } from './decision.ts';
import { destinationDevice } from './devices.ts';
const road = {
  id: 1,
  name: 'Road Trip',
  createdat: '2026-01-02',
  previewSongs: [{ name: 'Hello' }],
};
const night = {
  id: 2,
  name: 'Night Drive',
  createdat: '2026-02-01',
  previewSongs: [{ name: 'Song' }],
};
const gym = { id: 3, name: 'Gym', createdat: '2026-01-04' };
const all = [road, night, gym];
const find = (text, library = all) => matchPlaylists(playlistCommand(text), library);
it('understands personal playlists, shuffle, queue and Hinglish', () => {
  assert.deepEqual(find('Play my Road Trip playlist.'), [road]);
  assert.deepEqual(find('Play playlist called Road Trip'), [road]);
  assert.deepEqual(find('Shuffle my Gym playlist'), [gym]);
  assert.equal(playlistCommand('Shuffle my Gym playlist').action, 'shuffle');
  assert.equal(playlistCommand('Add my Romantic playlist to the queue').action, 'queue');
  assert.equal(playlistCommand('Meri sad songs wali playlist chalao').name, 'sad songs');
  assert.equal(playlistCommand('मेरी सफर वाली प्लेलिस्ट चलाओ').name, 'सफर');
  assert.deepEqual(find('Play my recently created playlist'), [night]);
});
it('leaves creation and ordinary requests alone and refuses unsupported combinations', () => {
  for (const text of [
    'Create a Gym playlist and play it',
    'play Gym',
    'send playlist to Rahul',
    'make a workout playlist',
    'Save these as Gym',
  ])
    assert.equal(playlistCommand(text), null);
  for (const text of [
    'Play my Gym playlist and delete it',
    'Add my Gym playlist',
    'Play my Gym playlist and stop after 10 minutes',
  ])
    assert.equal(playlistCommand(text), 'invalid');
});
it('prefers exact names, accepts a unique phrase or typo and keeps ambiguous matches', () => {
  const second = { ...road, id: 4, name: 'Road Trip 2' };
  assert.deepEqual(find('play my road trip playlist', [second, road]), [road]);
  assert.deepEqual(find('play my Road playlist', [road, second]), [road, second]);
  assert.deepEqual(find('play my Nigth Drive playlist'), [night]);
  assert.deepEqual(find('play my gymm playlist'), []);
  assert.deepEqual(find('play my Road Trip 3 playlist', [second]), []);
  assert.deepEqual(find('play my Road Trip playlist', [road, { ...road, id: 5 }]).length, 2);
  assert.equal(decide('strong', { kind: 'library', matches: 2 }).mode, 'review');
  assert.equal(decide('typed', { kind: 'library', matches: 1 }).mode, 'execute');
  assert.equal(decide('weak', { kind: 'library', matches: 1 }).mode, 'clarify');
  assert.deepEqual(rankPlaylists([road, night], [{ name: 'song' }]), [night, road]);
});
it('selects a destination before any track is playing', () => {
  assert.equal(
    playlistCommand('Play my Chill playlist on another device').destination,
    'on another device'
  );
  const phone = { deviceId: 'a', mobile: true },
    web = { deviceId: 'b', mobile: false };
  assert.equal(
    destinationDevice('other', {
      live: true,
      deviceId: 'a',
      devices: [phone, web],
      playback: null,
    }),
    web
  );
});
it('keeps library order and only shuffles a copy, skipping unplayable and duplicate rows', () => {
  const row = (id) => ({ songData: { id, download_url: [{ link: 'music' }] } });
  const rows = [row('a'), {}, row('b'), row('a'), { songData: { id: 'missing' } }, row('c')];
  assert.deepEqual(
    playlistTracks(rows, true, () => 0).map((s) => s.id),
    ['b', 'c', 'a']
  );
  assert.deepEqual(
    playlistTracks(rows, false).map((s) => s.id),
    ['a', 'b', 'c']
  );
  assert.throws(() => playlistTracks([], false), /no playable/);
});

it('accepts only standalone spoken choices and keeps device words in titles', () => {
  for (const text of ['the second one', '2nd', 'number 2', 'dusra wala', 'दूसरी']) {
    assert.equal(spokenChoiceIndex(text, true), 1);
  }
  assert.equal(spokenChoiceIndex('option 12', true), 11);
  for (const text of ['not the first', 'second or third', '2 more', 'cancel']) {
    assert.equal(spokenChoiceIndex(text, true), -1);
  }
  assert.deepEqual(playlistCommand('Play my Walk in Paris playlist on another device'), {
    action: 'play',
    name: 'Walk in Paris',
    destination: 'on another device',
  });
});
