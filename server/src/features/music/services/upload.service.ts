import { hinglish } from './hinglish.logic';
import {
  attachmentsEnabled,
  signUpload,
  readStart,
  removeObject,
} from '../../chat/services/attachment.storage';
import { randomUUID, createHash } from 'node:crypto';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { audiusMatches, searchTitle, type AudiusTrack } from './audius.logic';
import { Op } from 'sequelize';
import { findLyricsFor, toResult } from './lyrics.service';
import { parseLrc } from './lyrics.logic';
import sequelize from '@/utils/sequelize';
import { Song, SongLyrics } from '@/models/index';
import {
  audioDuration,
  isRecordingAlbum,
  maxMusicBytes,
  stagingKey,
  validMusicSize,
  mergeAlbumSongs,
  trackInfo,
  uploadData,
  type Album,
  type Track,
} from './upload.logic';

const provider = process.env.SONG_API_URL || 'https://song.thakur.dev';
export class UploadError extends Error {}

async function read<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Music provider unavailable');
  return (await response.json()) as T;
}

async function apple(path: string) {
  const { results } = await read<{ results: Track[] }>(
    'https://itunes.apple.com/' + path + '&country=in'
  );
  return results.filter(
    (t) =>
      t.kind === 'song' &&
      t.trackId &&
      t.trackName &&
      t.artistName &&
      t.collectionName &&
      t.trackTimeMillis > 0
  );
}

export async function findTracks(q: string) {
  return (await apple('search?entity=song&limit=12&term=' + encodeURIComponent(q))).map(trackInfo);
}

// Import previews must not populate the song catalog as normal listener search does.
export async function checkRecording(trackId: string, title: string) {
  const existing = await Song.findOne({
    where: { songId: 'upload-' + trackId },
    attributes: ['songData'],
  });
  if (existing) return { songs: [existing.songData] };
  const response = await read<{ data: { results: Record<string, unknown>[] } }>(
    provider + '/search/songs?limit=20&q=' + encodeURIComponent(title)
  );
  return { songs: response.data.results };
}

export async function findAlbums(q: string) {
  const { data } = await read<{ data: { results: Album[] } }>(
    provider + '/search/albums?limit=10&q=' + encodeURIComponent(q)
  );
  const exact = (album: Album) =>
    Number(album.name.trim().toLowerCase() === q.trim().toLowerCase());
  return data.results
    .sort((a, b) => exact(b) - exact(a))
    .slice(0, 10)
    .map(({ id, name, language, year, image }) => ({ id, name, language, year, image }));
}

type AlbumSong = { name: string; trackNumber?: number; duration: number };
async function albumById(id: string) {
  const { data } = await read<{ data: Album & { songs: AlbumSong[] } }>(
    provider + '/album?id=' + encodeURIComponent(id)
  );
  if (!data || String(data.id) !== id || !Array.isArray(data.songs))
    throw new UploadError('Album unavailable');
  return data;
}

export async function fullAlbum(id: string) {
  const [album, rows] = await Promise.all([
    isRecordingAlbum(id) ? null : albumById(id),
    Song.findAll({
      where: { songId: { [Op.like]: 'upload-%' }, songData: { album_id: id } },
      attributes: ['songData'],
      order: [['id', 'ASC']],
    }),
  ]);
  if (!album) {
    // iTunes provides the release identity and art. Only published recordings are playable.
    const songs = rows
      .map((row) => row.songData)
      .sort((a, b) => Number(a.trackNumber) - Number(b.trackNumber));
    const first = songs[0];
    if (!first) throw new UploadError('Album unavailable');
    return {
      id,
      name: first.album,
      type: 'album',
      image: first.image,
      year: first.year,
      language: first.language,
      artist_map: first.artist_map,
      songs,
      songcount: songs.length,
      song_count: songs.length,
      duration: songs.reduce((total, song) => total + Number(song.duration || 0), 0),
    };
  }
  if (!rows.length) return album;
  const songs = mergeAlbumSongs(
    album.songs,
    rows.map((row) => row.songData as AlbumSong)
  );
  return {
    ...album,
    songs,
    songcount: songs.length,
    duration: songs.reduce((total, song) => total + (Number(song.duration) || 0), 0),
  };
}

export async function recording(id: string) {
  const track = (await apple('lookup?id=' + id)).find((t) => String(t.trackId) === id);
  if (!track) throw new UploadError('Recording unavailable');
  return track;
}

const audius = 'https://api.audius.co/v1/tracks/';
export async function findStreams(trackId: string) {
  const track = await recording(trackId);
  const { data } = await read<{ data: AudiusTrack[] }>(
    audius + 'search?query=' + encodeURIComponent(searchTitle(track)) + '&limit=30'
  );
  return audiusMatches(track, data);
}

function ensureStorage() {
  const { R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, R2_PUBLIC_URL } =
    process.env;
  if (
    !R2_ENDPOINT ||
    !R2_ACCESS_KEY_ID ||
    !R2_SECRET_ACCESS_KEY ||
    !R2_BUCKET_NAME ||
    !R2_PUBLIC_URL?.startsWith('https://')
  )
    throw new UploadError('Music storage is not configured');
}

export async function prepareMusicUpload(userId: number, trackId: string, size: number) {
  ensureStorage();
  if (!attachmentsEnabled() || process.env.R2_CHAT_BUCKET_NAME === process.env.R2_BUCKET_NAME)
    throw new UploadError('Private upload storage is not configured');
  if (!validMusicSize(size)) throw new UploadError('Choose an MP3 up to 32 MB');
  if (await Song.findOne({ where: { songId: 'upload-' + trackId } }))
    throw new UploadError('This recording is already published');
  const uploadId = randomUUID();
  const key = stagingKey(userId, trackId, uploadId);
  if (!key) throw new UploadError('Invalid recording');
  return { uploadId, ...(await signUpload(key, 'audio/mpeg', size)) };
}

export async function publishStaged(
  userId: number,
  trackId: string,
  albumId: string,
  uploadId: unknown,
  lyrics?: unknown
) {
  const key = stagingKey(userId, trackId, uploadId);
  if (!key || typeof uploadId !== 'string') throw new UploadError('Invalid upload reference');
  try {
    const song = await publishTrack(trackId, albumId, { key, uploadId }, lyrics);
    void removeObject(key).catch(() => console.warn('Could not clear staged music upload'));
    return song;
  } catch (error) {
    if ((error as { name?: string }).name === 'NoSuchKey')
      throw new UploadError('The temporary upload expired. Retry to send the file again.');
    if (error instanceof UploadError)
      void removeObject(key).catch(() => console.warn('Could not clear rejected music upload'));
    throw error;
  }
}

function lyricsText(lines: SongLyrics['lines'], plainText: string | null) {
  return (
    lines
      ?.map(({ t, text }) => {
        const minutes = String(Math.floor(t / 60000)).padStart(2, '0');
        const seconds = ((t % 60000) / 1000).toFixed(3).padStart(6, '0');
        return '[' + minutes + ':' + seconds + '] ' + text;
      })
      .join('\n') ?? plainText
  );
}

export async function updatePublishedLyrics(songId: string, original: string, value: unknown) {
  const parsed = parseUploadLyrics(value);
  if (!parsed) throw new UploadError('Enter lyrics before saving.');
  return sequelize.transaction(async (transaction) => {
    const row = await SongLyrics.findByPk(songId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!row || row.kind === 'none' || lyricsText(row.lines, row.plainText) !== original)
      return null;
    await row.update(
      { ...parsed, source: 'SyncVibe', sourceRef: null, fetchedAt: new Date() },
      { transaction }
    );
    return toResult(row);
  });
}

export async function findUploadLyrics(trackId: string) {
  const track = await recording(trackId);
  // iTunes IDs cannot be used for Saavn's song-specific fallback.
  const data = uploadData(track, null, trackInfo(track).duration, '');
  const match = await findLyricsFor(null, data, new Set());
  if (match.kind === 'none') return null;
  const text = lyricsText(match.lines, match.plainText);
  const roman = text && hinglish(text);
  return { kind: match.kind, text, ...(roman && roman !== text ? { hinglish: roman } : {}) };
}

export function parseUploadLyrics(value: unknown) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || Buffer.byteLength(value) > 65536 || value.includes('\0'))
    throw new UploadError('Use plain text or LRC lyrics up to 64 KB.');
  const text = value.trim().replace(/\r\n?/g, '\n');
  if (!text) return null;
  if (!/\[\d+:/.test(text)) return { kind: 'plain' as const, plainText: text, lines: null };
  for (const line of text.split('\n')) {
    if (!line.trim() || /^\s*\[[a-z]+:.*\]\s*$/i.test(line)) continue;
    if (!/^\s*\[\d{1,3}:[0-5]?\d(?:[.:]\d{1,3})?\]/.test(line))
      throw new UploadError(
        'Give each lyric line a timestamp like [00:12.50], or remove timestamps.'
      );
  }
  const lines = parseLrc(text);
  if (!lines) throw new UploadError('Include at least four timed lyric lines or use plain text.');
  if (lines.reduce((sum, line) => sum + line.text.length, 0) > 512 * 1024)
    throw new UploadError('Too many repeated lyric timestamps.');
  return { kind: 'synced' as const, plainText: null, lines };
}

async function saveRecording(
  data: Record<string, unknown>,
  lyrics: ReturnType<typeof parseUploadLyrics>
) {
  if (!lyrics) return (await Song.getOrCreate(data)).songData;
  return sequelize.transaction(async (transaction) => {
    const song = await Song.getOrCreate(data, transaction);
    await SongLyrics.upsert(
      {
        songId: song.songId,
        ...lyrics,
        source: 'SyncVibe',
        sourceRef: null,
        rejectedRefs: [],
        fetchedAt: new Date(),
      },
      { transaction }
    );
    return song.songData;
  });
}

export async function publishTrack(
  trackId: string,
  albumId: string,
  source: { audio: Buffer } | { audiusId: string } | { key: string; uploadId: string },
  rawLyrics?: unknown
) {
  const songId = 'upload-' + trackId;
  const existing = await Song.findOne({ where: { songId } });
  // A timed-out browser can repeat finalization after the catalog insert succeeded.
  if (existing && 'uploadId' in source && existing.songData.uploadId === source.uploadId)
    return existing.songData;
  if (existing) throw new UploadError('This recording is already published');
  const lyrics = parseUploadLyrics(rawLyrics);
  const [track, saavnAlbum] = await Promise.all([
    recording(trackId),
    albumId && !isRecordingAlbum(albumId) ? albumById(albumId) : null,
  ]);
  const album = saavnAlbum ?? (albumId ? (trackInfo(track).release ?? null) : null);
  if (albumId && String(album?.id) !== albumId)
    throw new UploadError(
      'This album does not match the selected recording. Choose the album again.'
    );
  if ('audiusId' in source) {
    // Recheck eligibility at publication. Never persist a browser URL or a temporary CDN redirect.
    const { data } = await read<{ data: AudiusTrack }>(audius + source.audiusId);
    const [match] = audiusMatches(track, [data]);
    if (!match || match.id !== source.audiusId)
      throw new UploadError('This Audius stream is unavailable or no longer matches');
    return saveRecording(
      {
        ...uploadData(track, album, match.duration, match.stream),
        origin: 'audius',
        audiusId: match.id,
        url: match.url,
      },
      lyrics
    );
  }
  ensureStorage();
  const { R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, R2_PUBLIC_URL } =
    process.env;
  const signal = AbortSignal.timeout(16000);
  const bytes =
    'audio' in source
      ? source.audio
      : Buffer.from(await readStart(source.key, maxMusicBytes + 1, signal));
  if (!validMusicSize(bytes.length)) throw new UploadError('Choose an MP3 up to 32 MB');
  const duration = await audioDuration(bytes);
  if (!duration) throw new UploadError('Choose a valid MP3 file');
  if (Math.abs(duration - trackInfo(track).duration) > 10)
    throw new UploadError('Audio length differs from this recording by more than 10 seconds');
  const key = 'music/' + songId + '-' + createHash('sha256').update(bytes).digest('hex') + '.mp3';
  const s3 = new S3Client({
    region: 'auto',
    endpoint: R2_ENDPOINT,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  try {
    await s3.send(
      new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        Body: bytes,
        ContentType: 'audio/mpeg',
        CacheControl: 'public, max-age=31536000, immutable',
      }),
      { abortSignal: signal }
    );
  } finally {
    s3.destroy();
  }
  const songData = uploadData(track, album, duration, R2_PUBLIC_URL.replace(/\/$/, '') + '/' + key);
  // Only the fixed providers and the server's own object URL supply catalog fields.
  return saveRecording(
    'uploadId' in source ? { ...songData, uploadId: source.uploadId } : songData,
    lyrics
  );
}
