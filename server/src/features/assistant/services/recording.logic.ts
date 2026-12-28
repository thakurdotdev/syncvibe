import { words } from './title.logic';

type Song = Record<string, unknown>;

export function primaryCredits(song: Song) {
  const credits = (
    song.artist_map as { primary_artists?: { name?: string; id?: string | number }[] }
  )?.primary_artists;
  return Array.isArray(credits) ? credits : [];
}

function recordingKey(song: Song) {
  // Compilation credits often omit the composer or add a featured actor.
  const all = (song.artist_map as { artists?: { role?: string; name?: string }[] })?.artists;
  const singers = Array.isArray(all) ? all.filter((a) => /\bsinger\b/i.test(a.role ?? '')) : [];
  const names = (singers.length === 1 ? singers : primaryCredits(song))
    .map((a) => words(a.name ?? ''))
    .filter(Boolean)
    .sort();
  if (!names.length || !song.language || !(Number(song.duration) > 0)) return null;
  return JSON.stringify([
    words(String(song.name ?? song.title)),
    words(String(song.language)),
    names,
  ]);
}

function edition(song: Song) {
  const album =
    typeof song.album === 'string'
      ? song.album
      : ((song.album as { name?: string } | null)?.name ?? song.album_name);
  return Number(/\b(deluxe|edition|collection|hits|best of|compilation)\b/i.test(String(album)));
}

const plays = (s: Song) => Math.max(0, Number(s.play_count) || 0);
const date = (s: Song) => String(s.release_date || '9999');
const year = (s: Song) => Number(s.year) || Infinity;

// Only compare equally good title matches. Allow a second of rounding on either side of the recording length.
function recordingGroups(songs: Song[], affinity: (song: Song) => number) {
  const groups: {
    key: string | null;
    duration: number;
    song: Song;
    plays: number;
    affinity: number;
  }[] = [];
  for (const song of [...songs].sort((a, b) => Number(a.duration) - Number(b.duration))) {
    const key = recordingKey(song);
    const duration = Number(song.duration);
    const group = key && groups.find((g) => g.key === key && Math.abs(duration - g.duration) <= 2);
    if (!group) {
      groups.push({ key, duration, song, plays: plays(song), affinity: affinity(song) });
      continue;
    }
    // Do not count the same audience once per compilation.
    group.plays = Math.max(group.plays, plays(song));
    group.affinity = Math.max(group.affinity, affinity(song));
    if (
      (edition(song) - edition(group.song) ||
        year(song) - year(group.song) ||
        date(song).localeCompare(date(group.song)) ||
        plays(group.song) - plays(song)) < 0
    )
      group.song = song;
  }
  return groups;
}

// Keep catalog relevance order when choosing representatives for the bounded shortlist.
export function distinctRecordings(songs: Song[]) {
  const representatives = new Set(recordingGroups(songs, () => 0).map((group) => group.song));
  return songs.filter((song) => representatives.has(song));
}

export function preferredRecording(songs: Song[], affinity: (song: Song) => number) {
  if (!songs.length) return;
  const groups = recordingGroups(songs, affinity);
  if (groups.length === 1) return groups[0]!.song;
  groups.sort((a, b) => b.affinity - a.affinity);
  if (groups[0]!.affinity - groups[1]!.affinity >= 0.5) return groups[0]!.song;
  // A small popularity lead or missing counts are not evidence of intent.
  groups.sort((a, b) => b.plays - a.plays);
  const [top, runner] = groups;
  if (
    top!.plays >= 1000 &&
    runner!.plays > 0 &&
    top!.plays >= 4 * runner!.plays &&
    groups.every((g) => g.affinity <= top!.affinity)
  )
    return top!.song;
}

const parts = ['ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
export function numberedAlbum(album: string) {
  const match = album
    .trim()
    .match(/^(.+?)\s+(?:(?:part|chapter|vol(?:ume)?)\s+)?(\d{1,2}|[ivx]+)$/i);
  if (!match) return;
  const number = Number(match[2]) || parts.indexOf(match[2]!.toLowerCase()) + 2;
  if (number >= 2 && number <= 10) return { base: match[1]!, number };
}

// Only infer release order from dated, multi-track soundtracks with a known first release.
export function soundtrackAlias(
  part: { base: string; number: number },
  rows: { albumName: string | null; name: string | null; date: string | null }[]
) {
  const base = words(part.base);
  const albums = new Map<string, { date: string; titles: Set<string> }>();
  for (const row of rows) {
    const album = words(row.albumName ?? '');
    if (album !== base && !album.startsWith(base + ' ')) continue;
    if (
      /\b(?:deluxe|edition|remix|instrumental|karaoke|score|remastered|hits|collection|from)\b/.test(
        album.slice(base.length)
      )
    )
      continue;
    if (!row.name || !row.date || !/^\d{4}-\d\d-\d\d/.test(row.date)) continue;
    const item = albums.get(album) ?? { date: row.date, titles: new Set<string>() };
    item.titles.add(words(row.name));
    if (row.date < item.date) item.date = row.date;
    albums.set(album, item);
  }
  const ordered = [...albums]
    .filter(([, entry]) => entry.titles.size >= 2)
    .sort((a, b) => a[1].date.localeCompare(b[1].date));
  if (ordered[0]?.[0] !== base || ordered.length < part.number) return;
  for (const [i, [album, item]] of ordered.entries()) {
    if (ordered[i + 1]?.[1].date === item.date) return;
    const numbered = numberedAlbum(album);
    if (numbered && numbered.number !== i + 1) return;
  }
  return ordered[part.number - 1]![0];
}
