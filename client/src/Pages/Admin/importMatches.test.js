import assert from 'node:assert/strict';
import test from 'node:test';
import { audioMatches, matchingAlbum, catalogMatch } from './importMatches.js';
const track = {
  id: '1',
  name: 'Kabira',
  artist: 'Pritam, Tochi Raina & Rekha Bhardwaj',
  duration: 223,
  album: 'Yeh Jawaani Hai Deewani',
  year: 2013,
};
test('matches only an unambiguous album with the release year', () => {
  const album = { name: track.album, year: '2013' };
  assert.equal(matchingAlbum(track, [album]), album);
  assert.equal(matchingAlbum(track, [album, album]), null);
  assert.equal(matchingAlbum(track, [{ ...album, year: 2019 }]), null);
});
test('requires matching credits and excludes covers and unrelated soundtracks', () => {
  const good = { title: 'Kabira (From Yeh Jawaani Hai Deewani)', artist: 'Pritam' };
  const results = audioMatches(
    track,
    [
      good,
      { ...good, artist: 'Other' },
      { ...good, title: 'Kabira (From Another Movie)' },
      { ...good, title: 'Kabira (Acoustic Cover)' },
    ],
    [
      { artistMatch: true, verified: true, delta: 1 },
      { artistMatch: true, verified: true, delta: 11 },
    ]
  );
  assert.deepEqual(
    results.map((item) => item.score),
    [95, 90]
  );
  assert.equal(results[1].item, good);
});
test('exact imports outrank possible Saavn duplicates and names alone do not match', () => {
  const match = {
    id: 'song1',
    duration: 224,
    name: 'Kabira',
    artist_map: { primary_artists: [{ name: 'Rekha Bhardwaj' }] },
  };
  const exact = { id: 'upload-1' };
  assert.equal(catalogMatch(track, [match, exact]), exact);
  assert.equal(catalogMatch(track, [match]), match);
  assert.equal(
    catalogMatch(track, [
      { ...match, duration: 270 },
      { ...match, artist_map: null },
    ]),
    undefined
  );
});
