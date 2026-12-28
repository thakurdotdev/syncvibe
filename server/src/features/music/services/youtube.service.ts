import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { audioDuration, trackInfo, type Track } from './upload.logic';
import { searchTitle } from './audius.logic';

const run = promisify(execFile);
const common = [
  '--ignore-config',
  '--no-plugin-dirs',
  '--no-cache-dir',
  '--quiet',
  '--no-progress',
  '--socket-timeout',
  '10',
  '--retries',
  '1',
  '--extractor-retries',
  '1',
  '--js-runtimes',
  'node',
];
const env = () => ({ PATH: process.env.PATH, LANG: 'C.UTF-8' }) as unknown as NodeJS.ProcessEnv;

export class YoutubeError extends Error {}

export function videoId(input: unknown) {
  if (typeof input !== 'string' || input.length > 2048) return null;
  const valid = (value: string | null) => (value && /^[\w-]{11}$/.test(value) ? value : null);
  if (valid(input)) return input;
  const url = URL.parse(input);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (url.hostname === 'youtu.be') return valid(url.pathname.slice(1));
  if (
    !['youtube.com', 'www.youtube.com', 'music.youtube.com', 'm.youtube.com'].includes(url.hostname)
  )
    return null;
  if (url.pathname === '/watch') return valid(url.searchParams.get('v'));
  return valid(url.pathname.match(/^\/(?:shorts|embed)\/([\w-]+)$/)?.[1] ?? null);
}

interface Video {
  id: string;
  title: string;
  channel?: string;
  duration: number;
  live_status?: string;
}
export function videoMatches(track: Track, items: Video[]) {
  const info = trackInfo(track);
  const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const title = words(searchTitle(track));
  return items
    .flatMap((v) => {
      if (
        !v ||
        !videoId(v.id) ||
        typeof v.title !== 'string' ||
        !Number.isFinite(v.duration) ||
        Math.abs(v.duration - info.duration) > 10 ||
        v.live_status === 'is_live'
      )
        return [];
      const name = words(v.title);
      if (!title.length || !title.every((w) => name.includes(w))) return [];
      return [{ id: v.id, title: v.title, channel: v.channel, duration: Math.round(v.duration) }];
    })
    .sort((a, b) => Math.abs(a.duration - info.duration) - Math.abs(b.duration - info.duration))
    .slice(0, 5);
}

export async function searchYoutube(track: Track, signal: AbortSignal) {
  const info = trackInfo(track);
  const query = [searchTitle(track), info.artist, info.album, 'full audio'].join(' ').slice(0, 240);
  const { stdout } = await run(
    'yt-dlp',
    [...common, '--flat-playlist', '--dump-json', '--', 'ytsearch12:' + query],
    { env: env(), signal, maxBuffer: 2 * 1024 * 1024, timeout: 16000 }
  );
  return videoMatches(
    track,
    stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Video)
  );
}

export async function convertAudio(input: Buffer, signal: AbortSignal) {
  // Only decode the bytes on stdin. A media playlist must never open a file or a network connection.
  const conversion = run(
    'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-protocol_whitelist',
      'pipe',
      '-i',
      'pipe:0',
      '-map',
      '0:a:0',
      '-map_metadata',
      '-1',
      '-vn',
      '-threads',
      '1',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '192k',
      '-f',
      'mp3',
      'pipe:1',
    ],
    { env: env(), signal, encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: 30000 }
  );
  conversion.child.stdin?.on('error', () => {
    /* An early decoder exit is reported by execFile. */
  });
  conversion.child.stdin?.end(input);
  return (await conversion).stdout;
}

export async function youtubeAudio(track: Track, input: string, signal: AbortSignal) {
  const id = videoId(input);
  if (!id) throw new YoutubeError('Enter a YouTube video link');
  const duration = trackInfo(track).duration;
  // Rebuild the URL from the ID so a submitted URL can never select another extractor or host.
  const { stdout } = await run(
    'yt-dlp',
    [
      ...common,
      '--no-playlist',
      '--max-filesize',
      '40M',
      '--match-filters',
      '!is_live & duration >= ' + Math.max(1, duration - 10) + ' & duration <= ' + (duration + 10),
      '-f',
      'bestaudio[protocol=https]',
      '-o',
      '-',
      '--',
      'https://www.youtube.com/watch?v=' + id,
    ],
    { env: env(), signal, encoding: 'buffer', maxBuffer: 40 * 1024 * 1024, timeout: 55000 }
  );
  if (!stdout.length)
    throw new YoutubeError('No matching audio. Check the video length and availability.');
  const audio = await convertAudio(stdout, signal);
  const actual = await audioDuration(audio);
  if (!actual || Math.abs(actual - duration) > 10)
    throw new YoutubeError('Choose audio within 10 seconds of this recording.');
  return audio;
}
