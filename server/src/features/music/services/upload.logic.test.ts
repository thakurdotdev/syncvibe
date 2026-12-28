import assert from 'node:assert/strict';
import test from 'node:test';
import { audioDuration, mergeAlbumSongs, trackInfo, uploadData } from './upload.logic';
import { rankSearch } from './search.logic';

const track = {
  kind: 'song',
  trackId: 1073359667,
  trackName: 'Bhula Dena',
  artistName: 'Mustafa Zahid',
  collectionName: 'Aashiqui 2 (Original Motion Picture Soundtrack)',
  trackNumber: 7,
  trackTimeMillis: 240723,
  releaseDate: '2013-04-03',
  trackExplicitness: 'notExplicit',
  previewUrl: 'https://example.org/preview',
};
const album = {
  id: '1139549',
  name: 'Aashiqui 2',
  language: 'hindi',
  year: 2013,
  image: [50, 150, 500].map((size) => ({
    quality: String(size),
    link: 'https://example.org/cover',
  })),
};
const link = 'https://example.org/music/test.mp3';
const song = uploadData(track, album, 240, link);

test('catalog fields come from the selected recording, album and stored audio', () => {
  assert.equal(trackInfo(track).album, album.name);
  assert.equal(song.album_id, album.id);
  assert.equal(song.image, album.image);
  assert.deepEqual(song.download_url, [{ quality: 'original', link }]);
  assert.equal(song.duration, 240);
  assert.equal(JSON.stringify(song).includes('preview'), false);
  assert.equal(rankSearch('bhula dena', [{ song }]).ranked[0]?.song.id, song.id);
  assert.ok(uploadData(track, null, 240, link).image[2]);
});
test('the missing seventh song is inserted once and retains the remaining album order', () => {
  const original = Array.from({ length: 10 }, (_, i) => ({ name: String(i) }));
  const merged = mergeAlbumSongs(original, [song]);
  assert.equal(merged[6], song);
  assert.equal(merged[7], original[6]);
  assert.deepEqual(mergeAlbumSongs(merged, [song]), merged);
  assert.equal(original.length, 10);
});
test('a different length version with the same name survives album linking', () => {
  const other = { ...song, duration: 165 };
  assert.deepEqual(mergeAlbumSongs([other], [song]), [other, song]);
});
test('reject HTML and fake MP3s, measure MPEG frames', async () => {
  assert.equal(await audioDuration(Buffer.from('<html>missing</html>')), 0);
  assert.equal(await audioDuration(Buffer.from('ID3not music')), 0);
  const frame = Buffer.alloc(417);
  frame.set([255, 251, 144, 0]);
  assert.equal(await audioDuration(Buffer.concat(Array(100).fill(frame))), 3);
});
