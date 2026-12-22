import { regionalPrayerPattern } from './moods';
/**
 * Pure ranking rules for play-next. No database or cache access lives here, so the rules can
 * be unit tested and changed without touching how candidates are fetched.
 */

export interface SongEntry {
  id: number;
  songId: string;
  name: string;
  singers: string[];
  musicDirectors: string[];
  lyricists: string[];
  albumName: string;
  albumId: string;
  language: string;
  duration: number;
  playCount: number;
  year: number;
  isVariant: boolean;
}

export interface ScoredItem {
  songId: string;
  score: number;
  name: string;
  topSinger: string;
  album?: string;
}

const VARIANT_TAGS = [
  'duet',
  'solo',
  'remix',
  'dubstep',
  'edm',
  'lofi',
  'lo-fi',
  'slowed',
  'sped up',
  'reverb',
  '8d',
  'mashup',
  'smashup',
  'mix',
  'flip',
  'nightcore',
  'bass boosted',
  'phonk',
  'trap',
  'instrumental',
  'karaoke',
  'dialogue',
  'cover',
  'recreated',
  'unplugged',
  'acoustic',
  'reprise',
  'jhankar',
  'jhankar beats',
];

/** Editors placing two songs together is the strongest signal of fit, so it can outweigh a singer. */
const PLAYLIST_LINK_POINTS = 120;
const MAX_PLAYLIST_LINK_POINTS = 70;
const MAX_SONGS_PER_SINGER = 4;
/** Longer than this is usually film dialogue or a long recital, not a next song. */
const LONG_TRACK_SECONDS = 600;
const SHORT_TRACK_SECONDS = 60;

export const normalize = (str: string | undefined | null): string =>
  (str || '').toLowerCase().trim();

export const cleanTitle = (name: string): string => {
  return normalize(name)
    .normalize('NFKC')
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/\s*[([].*?[)\]]/g, '')
    .replace(
      /\s*-\s*(from|feat|ft|solo|remix|unplugged|reprise|acoustic|lofi|slowed|reverb|version|male|female|duet|sad|happy|jhankar|remastered|deluxe).*$/i,
      ''
    )
    .replace(
      /\s+(?:(?:male|female|solo|duet|acoustic|reprise|unplugged|soundtrack|film|movie|album|original|radio|piano|orchestral)\s+)*(?:solo|duet|reprise|unplugged|version|edit|original soundtrack|title track|ost|theme song)$/iu,
      ''
    )
    .replace(/['’‘`]/gu, '')
    .replace(/[\p{P}\p{Z}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

export const hasVariantTag = (name: string): boolean => {
  const lower = normalize(name);
  return VARIANT_TAGS.some((tag) => {
    const pattern = new RegExp(`\\b${tag}\\b|[\\(\\[]\\s*${tag}`, 'i');
    return pattern.test(lower);
  });
};

export const dedupKey = (name: string, artist: string): string =>
  `${cleanTitle(name)}::${normalize(artist)}`;

const containsWord = (title: string, inner: string): boolean => {
  const escaped = inner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'u').test(title);
};

// One word ("Baarish") is too common a title to prove two songs are the same song.
const containsTitle = (title: string, inner: string): boolean =>
  inner.split(' ').length >= 2 && containsWord(title, inner);

/** True for another copy, cover, remix or mashup of the song that is already playing. */
export const isVersionOfSeed = (candidateName: string, seedName: string): boolean => {
  const candidate = cleanTitle(candidateName);
  const seed = cleanTitle(seedName);
  if (!candidate || !seed) return false;
  if (candidate === seed || containsTitle(candidate, seed) || containsTitle(seed, candidate)) {
    return true;
  }
  // A one-word title is only proof with a variant tag: "Saiyaara Reprise", not "Baarish Ban Jaana".
  return (
    (hasVariantTag(candidateName) && containsWord(candidate, seed)) ||
    (hasVariantTag(seedName) && containsWord(seed, candidate))
  );
};

/** Long tracks only follow long tracks, so a recital can follow a recital but not a film song. */
export const hasPlausibleLength = (
  candidate: Pick<SongEntry, 'duration'>,
  seed: Pick<SongEntry, 'duration'>
): boolean => {
  if (candidate.duration <= 0) return true;
  if (candidate.duration > LONG_TRACK_SECONDS && seed.duration <= LONG_TRACK_SECONDS) return false;
  if (candidate.duration < SHORT_TRACK_SECONDS && seed.duration >= SHORT_TRACK_SECONDS)
    return false;
  return true;
};

const normalizePlayCount = (playCount: number): number => {
  if (!playCount || playCount <= 0) return 0;
  return Math.min(Math.log10(playCount) / 9, 1);
};

const shares = (a: string[], b: string[]): boolean => a.some((item) => b.includes(item));

/**
 * Whether the candidate has something real in common with the playing song: editors put them
 * together, or they share an album, singer or composer. Language and era alone aren't enough,
 * they let any song of the day follow any other. Nor is a lyricist: one writer spans film
 * songs and devotional ones.
 */
export const isRelatedToSeed = (
  candidate: SongEntry,
  baseSong: SongEntry,
  linkStrength = 0
): boolean =>
  linkStrength > 0 ||
  (!!candidate.albumId && candidate.albumId === baseSong.albumId) ||
  (!!candidate.albumName && candidate.albumName === baseSong.albumName) ||
  shares(candidate.singers, baseSong.singers) ||
  shares(candidate.musicDirectors, baseSong.musicDirectors);

export const sameAlbum = (a: SongEntry, b: SongEntry) =>
  !!((a.albumId && a.albumId === b.albumId) || (a.albumName && a.albumName === b.albumName));

export function matchesLanguage(seed: string | undefined, candidate: string | undefined | null) {
  const language = normalize(seed);
  return !!language && language !== 'unknown' && language === normalize(candidate);
}

export function albumContinuity(
  fit: number,
  similarity?: number,
  seed?: number[],
  candidate?: number[],
  sharedScore = false
) {
  if (fit < 0) return false;
  if (seed && candidate && Math.abs(seed[4]! - candidate[4]!) > 1.6) return false;
  return sharedScore || fit > 0 || (similarity ?? 0) >= 0.86;
}

export function regionalFit(
  seed: SongEntry,
  song: SongEntry,
  mood?: string,
  other?: string,
  theme = 0
) {
  if (
    !matchesLanguage(seed.language, song.language) ||
    seed.isVariant !== song.isVariant ||
    moodFit(mood, other) < 0
  )
    return 0;
  // Sparse catalogs often mix folk, film and worship releases in the same year.
  const sacred =
    /\b(mataji|mahima|mandir|devji|dham|jyot(?:i|an)?|bhajan|darshan|dhun|krishna|ram lakhan|ram vivah|sita ram|shyam baba|khwaja|hazrat|naat|hamd|kalam|allah|ramzan|roze ka|islamic|hafiz|pir baba|waheguru)\b/i;
  const prayer = (track: SongEntry) =>
    regionalPrayer(track.name + ' ' + track.albumName) ||
    sacred.test(track.name + ' ' + track.albumName);
  if (prayer(seed) !== prayer(song)) return 0;
  if (mood && mood === other) return 16;
  if (theme >= 0.6) return 14;
  const cue = (name: string) =>
    name
      .match(
        /\b(ghazal|qawwali|vivah|shaadi|wedding|holi|garba|chhath|folk|rap|trance|lullaby|piano|orchestral)\b/i
      )?.[1]
      ?.toLowerCase();
  const a = cue(seed.name + ' ' + seed.albumName),
    b = cue(song.name + ' ' + song.albumName);
  if (a || b) return a === b ? 12 : 0;
  if (prayer(seed)) return 0;
  // For sparse stations only, require a similar era and running time as well as language.
  if (!seed.year || !song.year || !seed.duration || !song.duration || mood || other) return 0;
  const years = Math.abs(seed.year - song.year);
  const difference = Math.abs(seed.duration - song.duration) / seed.duration;
  return years <= 5 && difference <= 0.18 ? 9 - years * 0.5 - difference * 20 : 0;
}

export const scoreSong = (candidate: SongEntry, baseSong: SongEntry, linkStrength = 0): number => {
  let score = 0;
  score += Math.min(linkStrength * PLAYLIST_LINK_POINTS, MAX_PLAYLIST_LINK_POINTS);
  if (sameAlbum(candidate, baseSong)) score += 12;

  const sharedSingers = candidate.singers.filter((s) => baseSong.singers.includes(s));
  // Ensemble credits describe one recording, not independent votes for similarity.
  if (sharedSingers.length) score += 35 + Math.min(sharedSingers.length - 1, 2) * 5;

  const sharedMDs = candidate.musicDirectors.filter((m) => baseSong.musicDirectors.includes(m));
  if (sharedMDs.length) score += 20;

  const sharedLyricists = candidate.lyricists.filter((l) => baseSong.lyricists.includes(l));
  if (sharedLyricists.length > 0) score += 10;

  if (candidate.language && candidate.language === baseSong.language) score += 20;
  else if (candidate.language && baseSong.language && candidate.language !== baseSong.language)
    score -= 50;

  if (candidate.year > 0 && baseSong.year > 0) {
    const yearDiff = Math.abs(candidate.year - baseSong.year);
    if (yearDiff === 0) score += 10;
    else if (yearDiff <= 3) score += 7;
    else if (yearDiff <= 5) score += 4;
    else if (yearDiff > 12) score -= 15;
  }

  if (baseSong.isVariant !== candidate.isVariant) score -= 35;
  score += normalizePlayCount(candidate.playCount) * 5;

  return score;
};

/**
 * Best score first, with a cap per singer and the same singer kept apart where possible.
 * Spacing only moves a song back when a different singer is next in line, so strong matches
 * stay near the top instead of being outranked by every other singer's best song.
 */
export const rankWithDiversity = (scored: ScoredItem[], limit: number): string[] => {
  const seenTitles = new Set<string>();
  const songsPerSinger = new Map<string, number>();
  const pool: ScoredItem[] = [];

  for (const item of [...scored].sort((a, b) => b.score - a.score)) {
    const title = cleanTitle(item.name);
    if (seenTitles.has(title)) continue;

    const singer = item.topSinger || 'unknown';
    const count = songsPerSinger.get(singer) ?? 0;
    if (count >= MAX_SONGS_PER_SINGER) continue;
    seenTitles.add(title);
    songsPerSinger.set(singer, count + 1);
    pool.push(item);
  }

  const result: string[] = [];
  const albums = new Map<string, number>();
  let lastSinger: string | null = null;
  while (pool.length > 0 && result.length < limit) {
    // Avoid a large jump in relevance just to alternate artists.
    // Prefer a third album over a third track from one soundtrack in the first six.
    const eligible = (item: ScoredItem) =>
      result.length >= 6 || !item.album || (albums.get(item.album) ?? 0) < 2;
    const first = Math.max(0, pool.findIndex(eligible));
    const differentSinger = pool.findIndex(
      (item) =>
        eligible(item) && item.topSinger !== lastSinger && item.score >= pool[first]!.score - 18
    );
    const [next] = pool.splice(differentSinger < 0 ? first : differentSinger, 1);
    if (next!.album) albums.set(next!.album, (albums.get(next!.album) ?? 0) + 1);
    result.push(next!.songId);
    lastSinger = next!.topSinger;
  }
  return result;
};

// Keep the main ranking intact while sharing title and singer caps with the fallback.
export function fillSparseRanking(scored: ScoredItem[], reserve: ScoredItem[], target: number) {
  const ranked = rankWithDiversity(scored, 100);
  if (ranked.length >= target || !reserve.length) return ranked;
  const accepted = new Set(scored.map((item) => item.songId));
  const extras = reserve.filter((item) => !accepted.has(item.songId));
  const combined = rankWithDiversity([...scored, ...extras], target);
  return [...ranked, ...combined.filter((id) => !accepted.has(id))].slice(0, target);
}

// Editorial labels are incomplete. Missing evidence is neutral, and overlapping
// moods are a softer signal than a direct match.
const energyGroups = [
  ['chill', 'sad', 'romantic', 'soft'],
  ['party', 'workout', 'energetic'],
];
export function moodFit(seed?: string, candidate?: string) {
  if (!seed || !candidate) return 0;
  if (seed === candidate) return 32;
  if (
    (seed === 'hiphop' && ['romantic', 'sad', 'chill', 'soft'].includes(candidate)) ||
    (candidate === 'hiphop' && ['romantic', 'sad', 'chill', 'soft'].includes(seed))
  )
    return -42;
  if (seed === 'devotional' || candidate === 'devotional') return -80;
  const group = energyGroups.find((g) => g.includes(seed));
  if (!group) return 0;
  if (group.includes(candidate)) return 8;
  return energyGroups.some((g) => g.includes(candidate)) ? -42 : 0;
}

// Explicit recording or ministry credits are stronger evidence than a shared singer.
export function worshipRecording(song: Pick<SongEntry, 'name' | 'albumName' | 'singers'>) {
  return /\b(yesayya|yesu prabhu|yesu kristu|christian worship|praise (?:and|&) worship|gospel hymns?|hosanna ministries)\b|యేసయ్య|యేసు క్రీస్తు/iu.test(
    [song.name, song.albumName, ...song.singers].join(' ')
  );
}

// Require both religious honorifics around a name. "Ji" alone occurs in film credits.
export function devotionalCredit(credits: string = '') {
  return /(?:^|,)\s*(?:pujya|param pujya|sant|swami)\s+[^,]+\s+maharaj(?:\s*,|$)/iu.test(credits);
}

export function playbackMood(title: string, editorial?: string, inferred?: string) {
  if (/\b(battle theme|fight theme|action theme|war theme|rage anthem|power anthem)\b/i.test(title))
    return 'workout';
  if (editorial && editorial !== 'retro') return editorial;
  if (/\b(disco|dance floor|club mix|party anthem|bhangra)\b/i.test(title)) return 'party';
  return inferred;
}

// Keep style evidence separate from mood. A sad rock track and a sad pop track
// can share an editorial mood without belonging to the same station.
export const playbackStyles = [
  ['rock', 'alternative rock|indie rock|alt rock|rock|grunge'],
  ['pop', 'pop'],
  ['metal', 'metal|heavy metal'],
  ['electronic', 'edm|techno|house music|trance'],
  ['folk', 'folk|lok geet|lokgeet|ghoomar|maand|panihari|लोकगीत|घूमर'],
  ['ghazal', 'ghazals?|ग़ज़ल'],
  ['qawwali', 'qawwalis?|kawwali'],
  ['classical', 'hindustani classical|carnatic|raagas?|raags?'],
  ['jazz', 'jazz'],
  ['wedding', 'wedding|shaadi|byah|banna banni|विवाह'],
] as const;

const stylePatterns = playbackStyles.map(([style, terms]) => ({
  style,
  pattern: new RegExp('(?:^|[^\\p{L}\\p{M}])(?:' + terms + ')(?:$|[^\\p{L}\\p{M}])', 'iu'),
}));
export function recordingStyles(title: string, editorial?: Set<string>) {
  const styles = new Set(editorial);
  for (const { style, pattern } of stylePatterns) if (pattern.test(title)) styles.add(style);
  return styles;
}

export function genreFit(seed: Set<string>, other: Set<string>) {
  if (!seed.size || !other.size) return 0;
  for (const style of seed) if (other.has(style)) return 24;
  if ((seed.has('rock') && other.has('metal')) || (seed.has('metal') && other.has('rock')))
    return 4;
  return -24;
}

const regionalRecording = new RegExp(regionalPrayerPattern, 'iu');
export function regionalPrayer(text: string) {
  return regionalRecording.test(text);
}

export function instrumentalReserve(
  seed: SongEntry,
  song: SongEntry,
  fit: number,
  sharedStyle: boolean
) {
  if (
    seed.language !== 'instrumental' ||
    song.language !== seed.language ||
    seed.isVariant !== song.isVariant ||
    !seed.duration ||
    !song.duration ||
    Math.abs(song.duration - seed.duration) > seed.duration * 0.5
  )
    return 0;
  const calm = /\b(sleep|sleeping|lullaby|meditation|relaxation)\b/i;
  if (calm.test(seed.name + ' ' + seed.albumName) !== calm.test(song.name + ' ' + song.albumName))
    return 0;
  // Without a cosine neighbor, require a close trait profile or a corroborating style.
  return fit >= 5 || (sharedStyle && fit > 0) ? fit + (sharedStyle ? 5 : 0) : 0;
}

// Unlabelled recordings may borrow a style from several independently tagged neighbors.
// Only use these votes for ranking, never as a veto or another source of votes.
export function neighborStyle(
  neighbors: ReadonlyMap<string, number> | undefined,
  styles: ReadonlyMap<string, Set<string>>
) {
  const counts = new Map<string, number>();
  let tagged = 0;
  for (const [id, similarity] of neighbors ?? []) {
    const labels = styles.get(id);
    if (similarity < 0.88 || !labels?.size) continue;
    tagged++;
    for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return new Set(
    [...counts].filter(([, n]) => n >= 3 && n / tagged >= 0.75).map(([style]) => style)
  );
}
