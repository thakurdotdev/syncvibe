import { decodeEntities } from './lyrics.logic';
import https from 'node:https';
import { publicLookup } from '../../chat/link-preview.fetch';
import { audioDuration, maxMusicBytes } from './upload.logic';

export function songPage(value: unknown) {
  if (typeof value !== 'string' || value.length > 1024) return null;
  const slug = /^https:\/\/pendujatt\.com\.se\/song\/([a-zA-Z0-9_-]+)\/?(?:[?#].*)?$/.exec(
    value
  )?.[1];
  return slug ? 'https://pendujatt.com.se/song/' + slug : null;
}

export function downloadLink(html: string) {
  // Related songs share the page. Only use its dedicated track download buttons.
  for (const [tag] of html.matchAll(/<a\s[^>]*>/gi)) {
    if (!/class=["'][^"']*\bpj-dl-track\b/.test(tag)) continue;
    const id = /data-song-id=["'](\d+)["']/.exec(tag)?.[1];
    const link =
      /\shref=["'](https:\/\/bajaao\.pendujatt\.com\.se\/load\/(?:128|320)\/\d+\/(\d+)\/[\w%().+-]+\.mp3)["']/.exec(
        tag
      );
    if (id && link?.[2] === id) return link[1];
  }
  return null;
}

async function read(url: string, limit: number, signal: AbortSignal) {
  const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
    https.get(url, { lookup: publicLookup, signal, agent: false }, resolve).on('error', reject);
  });
  if (response.statusCode !== 200 || Number(response.headers['content-length']) > limit) {
    response.destroy();
    throw new Error('Download unavailable');
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of response) {
    length += chunk.length;
    if (length > limit) throw new Error('Download too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

export async function penduAudio(page: string, duration: number) {
  const signal = AbortSignal.timeout(18000);
  const link = downloadLink((await read(page, 512 * 1024, signal)).toString());
  if (!link) throw new Error('No download');
  const bytes = await read(link, maxMusicBytes, signal);
  const seconds = await audioDuration(bytes);
  if (!seconds || Math.abs(seconds - duration) > 10) return null;
  return bytes;
}

export function penduResults(html: string, query: string) {
  const results = new Map<string, { url: string; title: string; artist: string }>();
  for (const [, attrs, content] of html.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const url = songPage(/\bhref=["']([^"']+)["']/i.exec(attrs!)?.[1]);
    if (!url || results.has(url)) continue;
    const title = /class=["']pj-chart-t["']>([^<]+)</.exec(content!)?.[1];
    const artist = /class=["']pj-chart-a["']>([^<]+)</.exec(content!)?.[1];
    if (title?.trim())
      results.set(url, {
        url,
        title: decodeEntities(title.trim()),
        artist: decodeEntities(artist?.trim() || ''),
      });
  }
  const exact = (title: string) => Number(title.toLowerCase() === query.toLowerCase());
  return [...results.values()].sort((a, b) => exact(b.title) - exact(a.title)).slice(0, 10);
}

export async function searchPendu(query: string) {
  const url = 'https://pendujatt.com.se/search.php?' + new URLSearchParams({ q: query });
  const html = await read(url, 512 * 1024, AbortSignal.timeout(9000));
  return penduResults(html.toString(), query);
}
