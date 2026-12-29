import { parseBuffer } from 'music-metadata';

export interface Track {
  trackId: number;
  trackName: string;
  artistName: string;
  collectionName: string;
  trackNumber: number;
  trackTimeMillis: number;
  releaseDate: string;
  trackExplicitness: string;
  kind: string;
}

export interface Album {
  id: string;
  name: string;
  language: string;
  year: number;
  image: { quality: string; link: string }[];
}

export function trackInfo(track: Track) {
  return {
    id: String(track.trackId),
    name: track.trackName,
    artist: track.artistName,
    album: track.collectionName.replace(/\s*\(Original Motion Picture Soundtrack\)$/i, ''),
    year: Number(track.releaseDate?.slice(0, 4)) || 0,
    position: track.trackNumber,
    duration: Math.round(track.trackTimeMillis / 1000),
  };
}

export async function audioDuration(bytes: Buffer) {
  const parsed = await parseBuffer(bytes, undefined, { duration: true, skipCovers: true }).catch(
    () => null
  );
  const format = parsed?.format;
  if (
    !format?.duration ||
    !Number.isFinite(format.duration) ||
    format.container !== 'MPEG' ||
    !format.codec?.endsWith('Layer 3')
  )
    return 0;
  return Math.round(format.duration);
}

export function uploadData(track: Track, album: Album | null, duration: number, link: string) {
  const info = trackInfo(track);
  const artists = info.artist
    .split(', ')
    .map((name) => ({ name, role: 'singer', type: 'artist', id: '', image: [] }));
  const fallback = [50, 150, 500].map((size) => ({
    quality: size + 'x' + size,
    link: 'https://syncvibe.thakur.dev/android-chrome-512x512.png',
  }));
  return {
    id: 'upload-' + info.id,
    name: info.name,
    subtitle: info.artist,
    type: 'song',
    origin: 'upload',
    artist_map: { artists, primary_artists: artists, featured_artists: [] },
    album: album?.name || info.album,
    album_id: album ? String(album.id) : '',
    trackNumber: info.position,
    year: album?.year || info.year,
    language: album?.language || 'unknown',
    explicit: track.trackExplicitness === 'explicit',
    duration,
    image: album?.image?.[2] ? album.image : fallback,
    download_url: [{ quality: 'original', link }],
  };
}

export function mergeAlbumSongs<
  T extends { name: string; trackNumber?: number; duration?: number },
>(songs: T[], uploads: T[]) {
  const result = [...songs];
  for (const song of uploads
    .slice()
    .sort((a, b) => (a.trackNumber ?? Infinity) - (b.trackNumber ?? Infinity))) {
    const index = result.findIndex(
      (s) =>
        s.name.trim().toLowerCase() === song.name.trim().toLowerCase() &&
        (!s.duration || !song.duration || Math.abs(s.duration - song.duration) <= 10)
    );
    if (index >= 0) result[index] = song;
    else result.splice(song.trackNumber ? song.trackNumber - 1 : result.length, 0, song);
  }
  return result;
}

export const maxMusicBytes = 32 * 1024 * 1024;
export const validMusicSize = (size: unknown): size is number =>
  typeof size === 'number' && Number.isSafeInteger(size) && size > 0 && size <= maxMusicBytes;

export function stagingKey(userId: number, trackId: string, uploadId: unknown) {
  if (
    !/^\d{1,18}$/.test(trackId) ||
    typeof uploadId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(uploadId)
  )
    return null;
  return 'music-staging/' + userId + '/' + trackId + '/' + uploadId;
}
