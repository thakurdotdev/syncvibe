import { moodByKey } from '../../music/services/moods';

export interface Selection {
  artists: string[];
  title?: string;
  mood?: string;
  language?: string;
  limit: number;
  excludeRecentDays?: number;
  playlist?: string;
  personal?: boolean;
}

function validText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 80 &&
    !/[%_\\]/.test(value)
  );
}

export function validateSelection(input: unknown): Selection | null {
  if (!input || typeof input !== 'object') return null;
  const value = input as Record<string, unknown>;
  const {
    artists = [],
    title,
    mood,
    language,
    limit = 20,
    excludeRecentDays,
    playlist,
    personal,
  } = value;
  if (!Array.isArray(artists) || artists.length > 4 || !artists.every(validText)) return null;
  if (title !== undefined && !validText(title)) return null;
  if (language !== undefined && !validText(language)) return null;
  if (playlist !== undefined && !validText(playlist)) return null;
  if (mood !== undefined && (!validText(mood) || !moodByKey(mood))) return null;
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 50) return null;
  if (
    excludeRecentDays !== undefined &&
    (typeof excludeRecentDays !== 'number' ||
      !Number.isInteger(excludeRecentDays) ||
      excludeRecentDays < 1 ||
      excludeRecentDays > 365)
  )
    return null;
  if (personal !== undefined && typeof personal !== 'boolean') return null;
  const filtered = Boolean(artists.length || title || mood || language || excludeRecentDays);
  if (personal ? filtered : !filtered) return null;
  return {
    artists: artists.map((a) => a.trim()),
    title,
    mood,
    language: language?.toLowerCase(),
    limit,
    excludeRecentDays,
    playlist,
    personal,
  };
}

export function parseMusic(command: string): Selection | null {
  let text = command.trim().replace(/[.!?]+$/, '');
  // A named playlist without filters uses the same picks as “play something for me”.
  const named = text.match(/^(?:create|make) (?:a )?playlist (?:named|called) (.+?) and play it$/i);
  if (named && !/\b(?:with|of|for|by)\b/i.test(named[1]!)) {
    return validateSelection({ personal: true, playlist: named[1] });
  }
  const create = text.match(
    /^(?:create|make) (?:a )?playlist(?: (?:named|called) (.+?))? (?:of|with|for) (.+)$/i
  );
  const playlist = create ? (create[1] ?? 'My mix') : undefined;
  if (create) text = create[2]!.replace(/ and play (?:it|the playlist)$/i, '');
  else if (!/^play /i.test(text) && !/(?:chalao|bajao)$/i.test(text)) return null;
  text = text
    .replace(/^play /i, '')
    .replace(/ (?:chalao|bajao)$/i, '')
    .trim();
  if (/^(?:something based on my taste|my recommendations|something for me)$/i.test(text))
    return validateSelection({ personal: true, playlist });
  const recent = text.match(
    / (?:that )?i (?:haven't|have not) (?:heard|played) in the last (\d+) days$/i
  );
  const excludeRecentDays = recent ? Number(recent[1]) : undefined;
  if (recent) text = text.slice(0, recent.index);
  if (/\b(?:except|without|not|recently|similar|but|last|from|avoid|excluding)\b/i.test(text))
    return null;
  const count = text.match(/^([0-9]+) /);
  const mood = text
    .match(/\b(romantic|sad|party|chill|workout|retro|hiphop|devotional)\b/i)?.[1]
    ?.toLowerCase();
  const language = text.match(
    /\b(hindi|english|punjabi|tamil|bengali|marathi|telugu|malayalam|kannada)\b/i
  )?.[1];
  const track = text.match(/^(.+?) by (.+)$/i);
  if (track && !/\b(songs?|music|gaane|gane)\b/i.test(track[1]!) && !mood && !language) {
    return validateSelection({
      title: track[1],
      artists: [track[2]],
      limit: 1,
      playlist,
      excludeRecentDays,
    });
  }
  const artistRequest = /\b(songs|music|gaane|gane|ke|by)\b/i.test(text);
  const remaining = text
    .slice(count?.[0].length ?? 0)
    .replace(/\b(songs?|music|gaane|gane|ke|by)\b/gi, ' ')
    .replace(mood ? new RegExp('\\b' + mood + '\\b', 'i') : /^$/, ' ')
    .replace(language ?? '', ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const title = !artistRequest && remaining ? remaining : undefined;
  const artists = artistRequest && remaining ? remaining.split(/ (?:and|aur|&) /i) : [];
  return validateSelection({
    artists,
    title,
    mood,
    language,
    excludeRecentDays,
    limit: count ? Number(count[1]) : title ? 1 : 20,
    playlist,
  });
}
