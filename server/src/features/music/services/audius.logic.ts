import { trackInfo, type Track } from './upload.logic';

export interface AudiusTrack {
  id: string;
  title: string;
  permalink?: string;
  duration: number;
  user: { name: string; is_verified: boolean };
  is_streamable: boolean;
  is_available: boolean;
  access: { stream: boolean };
  is_stream_gated: boolean;
  is_unlisted: boolean;
  is_delete: boolean;
  allowed_api_keys?: string[] | null;
  is_ai_generated?: boolean;
  cover_original_song_title?: string;
  remix_of?: { tracks?: unknown[] };
}

export const audiusId = (id: unknown): id is string =>
  typeof id === 'string' && /^[A-Za-z0-9]{1,32}$/.test(id);
const normalize = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const contains = (text: string, phrase: string) =>
  !!phrase && (' ' + text + ' ').includes(' ' + phrase + ' ');

export const searchTitle = (track: Track) =>
  track.trackName.replace(/\s*\(From ["“].*?["”]\)$/i, '').trim();

export function audiusMatches(track: Track, results: AudiusTrack[]) {
  const info = trackInfo(track);
  const title = normalize(searchTitle(track));
  const artists = info.artist
    .split(/,|&/)
    .map(normalize)
    .filter((a) => a.length >= 3);
  const album = normalize(info.album);
  return results
    .flatMap((item) => {
      if (
        !audiusId(item?.id) ||
        !item.title ||
        !item.user?.name ||
        !item.is_available ||
        !item.is_streamable ||
        item.access?.stream !== true ||
        item.is_stream_gated !== false ||
        item.is_unlisted ||
        item.is_delete ||
        item.allowed_api_keys?.length ||
        item.is_ai_generated ||
        item.cover_original_song_title ||
        item.remix_of?.tracks?.length
      )
        return [];
      const delta = Math.abs(item.duration - info.duration);
      if (!Number.isSafeInteger(item.duration) || item.duration <= 0 || delta > 10) return [];
      const name = normalize(item.title);
      if (!contains(name, title)) return [];
      // A similar runtime alone can't distinguish a cover from the soundtrack.
      const variants =
        name.match(
          /\b(?:remix|mashup|cover|slowed|reverb|instrumental|karaoke|reprise|unplugged|lofi|lo fi|sped up|live|acoustic|flip|edit|teaser|preview)\b/g
        ) ?? [];
      if (variants.some((v) => !contains(title, v))) return [];
      const artistMatch = artists.some((a) => contains(name, a) || normalize(item.user.name) === a);
      const albumMatch = album !== title && contains(name, album);
      if (!artistMatch && !albumMatch && name !== title) return [];
      const url = item.permalink?.startsWith('/')
        ? 'https://audius.co' + item.permalink
        : undefined;
      return [
        {
          id: item.id,
          url,
          title: item.title,
          uploader: item.user.name,
          verified: item.user.is_verified === true,
          duration: item.duration,
          artistMatch,
          albumMatch,
          delta,
          stream: 'https://api.audius.co/v1/tracks/' + item.id + '/stream',
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(b.artistMatch) - Number(a.artistMatch) ||
        Number(b.albumMatch) - Number(a.albumMatch) ||
        a.delta - b.delta
    )
    .slice(0, 5);
}
