import assert from 'node:assert/strict';
import test from 'node:test';
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { maxMusicBytes, stagingKey, validMusicSize } from './upload.logic';

test('staging keys belong to one user and recording and accept no paths', () => {
  const id = '597d85c3-1760-4c10-97ab-451ddbf9496e';
  assert.equal(stagingKey(42, '123', id), 'music-staging/42/123/' + id);
  assert.notEqual(stagingKey(42, '123', id), stagingKey(43, '123', id));
  assert.notEqual(stagingKey(42, '123', id), stagingKey(42, '124', id));
  for (const invalid of ['../chat/1', null, {}, id + '/x', 'https://example.org'])
    assert.equal(stagingKey(42, '123', invalid), null);
  for (const size of [null, 0, -1, 1.5, '42', maxMusicBytes + 1])
    assert.equal(validMusicSize(size), false);
  assert.equal(validMusicSize(maxMusicBytes), true);
});

test('validates private uploads, saves lyrics with the song and handles a lost publish response', async (t) => {
  const old = process.env;
  process.env = {
    ...old,
    DATABASE_URL: 'postgres://localhost/music_test',
    R2_ENDPOINT: 'https://storage.example.org',
    R2_CHAT_BUCKET_NAME: 'private',
    R2_BUCKET_NAME: 'public',
    R2_PUBLIC_URL: 'https://music.example.org',
    R2_ACCESS_KEY_ID: 'test',
    R2_SECRET_ACCESS_KEY: 'test',
    R2_CHAT_ACCESS_KEY_ID: 'test',
    R2_CHAT_SECRET_ACCESS_KEY: 'test',
  };
  t.after(() => {
    process.env = old;
  });
  const { Song, SongLyrics } = await import('@/models/index');
  const { prepareMusicUpload, publishStaged, parseUploadLyrics } = await import('./upload.service');
  assert.equal(parseUploadLyrics(undefined), null);
  assert.deepEqual(parseUploadLyrics('  पहली\r\nदूसरी  '), {
    kind: 'plain',
    plainText: 'पहली\nदूसरी',
    lines: null,
  });
  for (const bad of [42, 'आ'.repeat(23000), '[00:01]short', '[00:00]one\nmissing tag', 'a\0b'])
    assert.throws(() => parseUploadLyrics(bad));
  const timed = '[ar:test]\n[00:01.25]One\n[00:02]Two\n[00:03]Three\n[00:04]Four';
  assert.equal(parseUploadLyrics(timed)?.lines?.[0]?.t, 1250);
  let row;
  t.mock.method(Song, 'findOne', async () => row);
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      results: [
        {
          trackId: 123,
          kind: 'song',
          trackName: 'Test',
          artistName: 'Artist',
          collectionName: 'Bol (Original Motion Picture Soundtrack)',
          collectionId: 1547267756,
          trackNumber: 5,
          releaseDate: '2011-01-01',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/example/100x100bb.jpg',
          trackTimeMillis: 3000,
        },
      ],
    })
  );
  const frame = Buffer.alloc(417);
  frame.set([255, 251, 144, 0]);
  const audio = Buffer.concat(Array(100).fill(frame));
  const ticket = await prepareMusicUpload(42, '123', audio.length);
  const url = new URL(ticket.url);
  assert.equal(url.pathname, '/music-staging/42/123/' + ticket.uploadId);
  assert.equal(url.searchParams.get('X-Amz-Expires'), '900');
  assert.match(url.searchParams.get('X-Amz-SignedHeaders'), /content-length;content-type/);
  assert.equal(ticket.headers['Content-Type'], 'audio/mpeg');
  let bytes = Buffer.from('not audio');
  let writes = 0;
  t.mock.method(S3Client.prototype, 'send', async (cmd) => {
    if (cmd instanceof GetObjectCommand) {
      assert.equal(cmd.input.Bucket, 'private');
      return { Body: { transformToByteArray: async () => bytes } };
    }
    if (cmd instanceof PutObjectCommand) {
      writes++;
      assert.equal(cmd.input.Bucket, 'public');
      assert.deepEqual(cmd.input.Body, audio);
      return {};
    }
    assert.ok(cmd instanceof DeleteObjectCommand);
    assert.equal(cmd.input.Bucket, 'private');
    return {};
  });
  await assert.rejects(publishStaged(42, '123', '', ticket.uploadId), /valid MP3/);
  assert.equal(writes, 0);
  bytes = audio;
  const next = await prepareMusicUpload(42, '123', audio.length);
  const { default: sequelize } = await import('@/utils/sequelize');
  const tx = {};
  t.mock.method(sequelize, 'transaction', async (run) => run(tx));
  let saved;
  t.mock.method(SongLyrics, 'upsert', async (data, options) => {
    assert.equal(options.transaction, tx);
    saved = data;
  });
  t.mock.method(Song, 'getOrCreate', async (songData, transaction) => {
    assert.equal(transaction, tx);
    assert.equal(songData.lyrics, undefined);
    row = { songId: songData.id, songData };
    return row;
  });
  const { fullAlbum, publishTrack } = await import('./upload.service');
  await assert.rejects(publishTrack('123', 'itunes-555', { audio }), /does not match/);
  assert.equal(writes, 0);
  const song = await publishStaged(42, '123', 'itunes-1547267756', next.uploadId, timed);
  assert.equal(song.album_id, 'itunes-1547267756');
  assert.equal(song.album, 'Bol');
  t.mock.method(Song, 'findAll', async () => [
    row,
    { songData: { ...song, id: 'upload-222', trackNumber: 2 } },
  ]);
  const release = await fullAlbum('itunes-1547267756');
  assert.equal(release.name, 'Bol');
  assert.deepEqual(
    release.songs.map((item) => ('id' in item ? item.id : null)),
    ['upload-222', 'upload-123']
  );
  assert.equal(release.duration, 6);
  assert.equal(saved.songId, 'upload-123');
  assert.equal(saved.kind, 'synced');
  assert.equal(saved.source, 'SyncVibe');
  const { getLyrics, reportWrongLyrics } = await import('./lyrics.service');
  t.mock.method(SongLyrics, 'findByPk', async () => ({
    ...saved,
    kind: 'plain',
    plainText: 'Manual',
    fetchedAt: new Date(0),
  }));
  assert.deepEqual(await getLyrics('upload-123'), {
    kind: 'plain',
    text: 'Manual',
    source: 'SyncVibe',
  });
  assert.equal((await reportWrongLyrics('upload-123')).kind, 'plain');
  assert.equal(song.id, 'upload-123');
  assert.deepEqual(await publishStaged(42, '123', '', next.uploadId), song);
  assert.equal(writes, 1);
});

test('previews matched lyrics without sending an iTunes ID to Saavn', async (t) => {
  const old = process.env;
  process.env = { ...old, DATABASE_URL: 'postgres://localhost/music_test' };
  t.after(() => {
    process.env = old;
  });
  const { findUploadLyrics, parseUploadLyrics } = await import('./upload.service');
  const track = {
    trackId: 12,
    kind: 'song',
    trackName: 'Test Recording',
    collectionName: 'Test Album',
    artistName: 'Sample Singer',
    trackTimeMillis: 20000,
  };
  let entry = {
    id: 9,
    trackName: track.trackName,
    artistName: track.artistName,
    albumName: track.collectionName,
    duration: 20,
    syncedLyrics: '[00:01.25]First line\n[00:05]Second line\n[00:09]Third line\n[00:13]Last line',
    plainLyrics: 'A plain text recording for testing',
  };
  let alternative: typeof entry | undefined;
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(input);
    requests.push(url.hostname);
    if (url.hostname === 'itunes.apple.com') return Response.json({ results: [track] });
    return Response.json(
      url.pathname.endsWith('/get') ? entry : alternative ? [entry, alternative] : [entry]
    );
  });
  const synced = await findUploadLyrics('12');
  assert.equal(synced?.kind, 'synced');
  assert.equal(parseUploadLyrics(synced?.text)?.lines?.[0]?.t, 1250);
  const latin = entry;
  entry = {
    ...entry,
    syncedLyrics: '[00:01]ایک دو تین\n[00:05]دو تین چار\n[00:09]تین چار پانچ\n[00:13]چار پانچ چھ',
  };
  alternative = {
    ...entry,
    id: 10,
    syncedLyrics: '[00:01]एक दो तीन\n[00:05]दो तीन चार\n[00:09]तीन चार पाँच\n[00:13]चार पाँच छह',
  };
  // Offer the exact Urdu version to the editor, even with an alternate recording.
  assert.match((await findUploadLyrics('12'))?.text ?? '', /ایک/);
  const { findLyricsFor } = await import('./lyrics.service');
  const alternate = await findLyricsFor(
    'upload-12',
    {
      name: track.trackName,
      album: track.collectionName,
      duration: 20,
      language: 'hindi',
      artist_map: { artists: [{ name: track.artistName, role: 'singer' }] },
    },
    new Set()
  );
  assert.match(alternate.lines?.[0]?.text ?? '', /एक/);
  alternative = undefined;
  assert.match((await findUploadLyrics('12'))?.text ?? '', /ایک/);
  entry = { ...latin, syncedLyrics: '' };
  assert.deepEqual(await findUploadLyrics('12'), { kind: 'plain', text: entry.plainLyrics });
  entry = { ...entry, trackName: 'Unrelated Song' };
  assert.equal(await findUploadLyrics('12'), null);
  assert.deepEqual([...new Set(requests)], ['itunes.apple.com', 'lrclib.net']);
});

test('catalog edits require the unchanged original and keep line timestamps', async (t) => {
  const old = process.env;
  process.env = { ...old, DATABASE_URL: 'postgres://localhost/music_test' };
  t.after(() => {
    process.env = old;
  });
  const { default: sequelize } = await import('@/utils/sequelize');
  const { SongLyrics } = await import('@/models/index');
  const { updatePublishedLyrics } = await import('./upload.service');
  const existing = {
    kind: 'synced',
    source: 'lrclib',
    lines: [0, 1, 2, 3].map((n) => ({ t: n * 1000, text: 'دو' })),
    plainText: null,
    async update(values: object) {
      Object.assign(this, values);
    },
  };
  t.mock.method(sequelize, 'transaction', async (run) => run({ LOCK: { UPDATE: 'UPDATE' } }));
  t.mock.method(SongLyrics, 'findByPk', async () => existing);
  const original = existing.lines.map((_, i) => '[00:0' + i + '.000] دو').join('\n');
  const draft = original.replaceAll('دو', 'do');
  assert.equal(await updatePublishedLyrics('a', 'stale', draft), null);
  assert.equal(existing.source, 'lrclib');
  const result = await updatePublishedLyrics('a', original, draft);
  assert.equal(result?.kind, 'synced');
  if (result?.kind === 'synced') assert.deepEqual(result.lines[2], { t: 2000, text: 'do' });
  assert.equal(existing.source, 'SyncVibe');
});

test('import duplicate checks read the exact catalog entry before searching Saavn', async (t) => {
  const env = process.env;
  process.env = { ...env, DATABASE_URL: 'postgres://localhost/music_test' };
  t.after(() => {
    process.env = env;
  });
  const { Song } = await import('@/models/index');
  const { checkRecording } = await import('./upload.service');
  const songData = { id: 'upload-12' };
  let exists = true;
  t.mock.method(Song, 'findOne', async (options) => {
    assert.equal(options.where.songId, 'upload-12');
    return exists ? { songData } : null;
  });
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ data: { results: [{ id: 'saavn' }] } })
  );
  assert.deepEqual(await checkRecording('12', 'Kabira'), { songs: [songData] });
  assert.equal(fetch.mock.callCount(), 0);
  exists = false;
  assert.deepEqual(await checkRecording('12', 'Kabira'), { songs: [{ id: 'saavn' }] });
});
