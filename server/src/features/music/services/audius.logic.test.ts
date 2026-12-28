import assert from 'node:assert/strict';
import test from 'node:test';
import { audiusId, audiusMatches, searchTitle, type AudiusTrack } from './audius.logic';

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
};
const stream: AudiusTrack = {
  id: 'KEbJlY9',
  title: 'Bhula Dena - Mustafa Zahid, Jeet Gannguli, Sanjay Masoom',
  user: { name: 'Arif Project', is_verified: false },
  duration: 240,
  is_streamable: true,
  is_available: true,
  is_unlisted: false,
  is_delete: false,
  is_stream_gated: false,
  access: { stream: true },
};

test('prefers artist matches and constructs stream URLs only from Audius IDs', () => {
  const results = audiusMatches(track, [
    { ...stream, title: 'Bhula Dena', id: 'abcdef', duration: 241 },
    stream,
  ]);
  assert.equal(results[0]?.stream, 'https://api.audius.co/v1/tracks/KEbJlY9/stream');
  assert.equal(results[0]?.verified, false);
  assert.equal(results[0]?.delta, 1);
  assert.equal(results[1]?.artistMatch, false);
  assert.equal(
    searchTitle({ ...track, trackName: 'Bhula Dena (From "Aashiqui 2")' }),
    'Bhula Dena'
  );
  for (const id of ['https://test.invalid', '../test', '123?x', null, 1])
    assert.equal(audiusId(id), false);
});

test('rejects unavailable, gated, restricted and misleading recordings', () => {
  for (const patch of [
    { is_available: false },
    { is_streamable: false },
    { is_unlisted: true },
    { is_delete: true },
    { access: { stream: false } },
    { is_stream_gated: true },
    { allowed_api_keys: ['private'] },
    { is_ai_generated: true },
    { duration: 30 },
    { duration: 252 },
    { title: 'Bhula Dena - Mustafa Zahid remix' },
    { title: 'Bhula Dena cover' },
    { title: 'Bhula Dena Mujhe' },
    { title: 'Dena Bhula' },
    { remix_of: { tracks: [1] } },
    { id: '../audio' },
  ]) {
    assert.deepEqual(audiusMatches(track, [{ ...stream, ...patch }]), [], JSON.stringify(patch));
  }
});

test('recognizes album credits without inventing an artist match', () => {
  const [result] = audiusMatches(
    {
      ...track,
      trackName: 'O Saathi',
      collectionName: 'Baaghi 2',
      artistName: 'Atif Aslam',
      trackTimeMillis: 252000,
    },
    [{ ...stream, title: 'O-Saathi-b-Baaghi-2', duration: 252 }]
  );
  assert.equal(result?.albumMatch, true);
  assert.equal(result?.artistMatch, false);
});
