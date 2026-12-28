import assert from 'node:assert/strict';
import test from 'node:test';
import { videoId, videoMatches, youtubeAudio, YoutubeError } from './youtube.service';

const track = {
  kind: 'song',
  trackId: 1111741441,
  trackName: 'Zaroorat',
  artistName: 'Mustafa Zahid',
  collectionName: 'Ek Villain',
  trackNumber: 3,
  trackTimeMillis: 369000,
  releaseDate: '2014-05-28',
  trackExplicitness: 'notExplicit',
};
const id = '0ktkARZy4rw';
test('only a single canonical YouTube ID reaches the downloader', () => {
  for (const value of [
    id,
    'https://youtu.be/' + id + '?t=10',
    'https://www.youtube.com/watch?v=' + id + '&list=more',
    'https://music.youtube.com/watch?v=' + id,
    'https://youtube.com/shorts/' + id,
  ]) {
    assert.equal(videoId(value), id);
  }
  for (const value of [
    null,
    123,
    {},
    '--exec cmd',
    'file:///tmp/test',
    'http://localhost',
    'https://youtube.com.example.com/watch?v=' + id,
    'https://user@youtube.com/watch?v=' + id,
    'https://youtube.com/playlist?list=' + id,
    'https://youtu.be/' + id + '/path',
    'https://youtu.be/short',
    'https://youtube.com:8080/watch?v=' + id,
  ]) {
    assert.equal(videoId(value), null);
  }
});

test('skip short clips, live videos and unrelated titles, rank closest runtimes first', () => {
  const video = {
    id,
    title: 'Zaroorat Full Audio Song | Ek Villain',
    duration: 369,
    channel: 'T-Series',
  };
  const matches = videoMatches(track, [
    { ...video, id: 'xxxxxxxxxxx', duration: 376 },
    video,
    { ...video, duration: 30 },
    { ...video, live_status: 'is_live' },
    { ...video, title: 'Something else' },
    { ...video, id: '../../files' },
  ]);
  assert.deepEqual(
    matches.map((v) => v.duration),
    [369, 376]
  );
});

test('reject other sites before invoking external tools', async () => {
  await assert.rejects(
    youtubeAudio(track, 'https://example.org/watch?v=' + id, new AbortController().signal),
    YoutubeError
  );
});
