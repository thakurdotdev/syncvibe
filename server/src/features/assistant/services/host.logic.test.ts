import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hostRequest, roomPicks } from './host.logic';

test('requires a bounded list of unique other accounts, a room and a device', () => {
  const request = { name: 'Friday', deviceId: 'phone', guestIds: [2, 3] };
  assert.deepEqual(hostRequest({ ...request, createdBy: 99 }, 1), request);
  for (const guestIds of [[], [1], [2, 2], ['2'], [0], [2.2], [2, 3, 4, 5, 6, 7, 8, 9]])
    assert.equal(hostRequest({ ...request, guestIds }, 1), null);
  assert.equal(hostRequest({ ...request, name: ' ' }, 1), null);
  assert.equal(hostRequest({ ...request, deviceId: '' }, 1), null);
});
const song = (id: string, artist = id) => ({
  id,
  name: id,
  artist_map: { primary_artists: [{ name: artist, id: artist }] },
});
const listener = (...artists: string[]) => ({
  listens: [],
  taste: { languages: [], shareListening: true, artists: artists.map((id) => ({ id, name: id })) },
});
test('shared favourites win and a skip lowers that singer for the next refill', () => {
  const songs = [song('solo'), song('both'), song('another', 'both'), song('other')];
  const profiles = [listener('solo', 'both'), listener('both')];
  assert.deepEqual(roomPicks(songs, profiles, [], [], 2), [songs[1], songs[0]]);
  assert.deepEqual(roomPicks(songs, profiles, [], [], 2, songs[1]), [songs[0], songs[3]]);
});
test('all listeners can veto songs, versions and artists, even without contributing a profile', () => {
  const blocked = {
    titles: new Set(['version']),
    artistIds: new Set(['artist']),
    songIds: new Set(['track']),
  };
  const songs = [song('queued'), song('track'), song('version'), song('new', 'artist'), song('ok')];
  assert.deepEqual(roomPicks(songs, [], [blocked], ['queued'], 2), [songs[4]]);
});
