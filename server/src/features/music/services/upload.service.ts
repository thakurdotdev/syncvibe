import { createHash } from 'node:crypto';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { audiusMatches, searchTitle, type AudiusTrack } from './audius.logic';
import { Op } from 'sequelize';
import { Song } from '@/models/index';
import {
  audioDuration,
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

export async function findAlbums(q: string) {
  const { data } = await read<{ data: { results: Album[] } }>(
    provider + '/search/albums?limit=8&q=' + encodeURIComponent(q)
  );
  return data.results
    .slice(0, 8)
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
    albumById(id),
    Song.findAll({
      where: { songId: { [Op.like]: 'upload-%' }, songData: { album_id: id } },
      attributes: ['songData'],
      order: [['id', 'ASC']],
    }),
  ]);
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

export async function publishTrack(
  trackId: string,
  albumId: string,
  source: { audio: Buffer } | { audiusId: string }
) {
  const songId = 'upload-' + trackId;
  if (await Song.findOne({ where: { songId } }))
    throw new UploadError('This recording is already published');
  const [track, album] = await Promise.all([
    recording(trackId),
    albumId ? albumById(albumId) : null,
  ]);
  if ('audiusId' in source) {
    // Recheck eligibility at publication. Never persist a browser URL or a temporary CDN redirect.
    const { data } = await read<{ data: AudiusTrack }>(audius + source.audiusId);
    const [match] = audiusMatches(track, [data]);
    if (!match || match.id !== source.audiusId)
      throw new UploadError('This Audius stream is unavailable or no longer matches');
    const song = await Song.getOrCreate({
      ...uploadData(track, album, match.duration, match.stream),
      origin: 'audius',
      audiusId: match.id,
      url: match.url,
    });
    return song.songData;
  }
  const bytes = source.audio;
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
      })
    );
  } finally {
    s3.destroy();
  }
  const songData = uploadData(track, album, duration, R2_PUBLIC_URL.replace(/\/$/, '') + '/' + key);
  // Only the fixed providers and the server's own object URL supply catalog fields.
  const song = await Song.getOrCreate(songData);
  return song.songData;
}
