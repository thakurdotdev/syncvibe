import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { cleanTitle, type SongEntry } from './play-next.scoring';

const validId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id);

export function parseAudioIndex(raw: string) {
  const data = JSON.parse(raw);
  if (
    data?.version !== 1 ||
    !data.songs ||
    typeof data.songs !== 'object' ||
    Array.isArray(data.songs) ||
    Object.keys(data.songs).length > 1000
  )
    throw new Error('Invalid index');
  const songs = new Map<string, Map<string, number>>();
  for (const [seed, pairs] of Object.entries(data.songs)) {
    if (!validId(seed) || !Array.isArray(pairs) || pairs.length > 30)
      throw new Error('Invalid seed');
    const neighbors = new Map<string, number>();
    for (const pair of pairs) {
      if (!Array.isArray(pair) || pair.length !== 2) throw new Error('Invalid pair');
      const [id, score] = pair;
      if (
        !validId(id) ||
        id === seed ||
        neighbors.has(id) ||
        !Number.isFinite(score) ||
        score < 0.8 ||
        score > 1
      )
        throw new Error('Invalid neighbor');
      neighbors.set(id, score);
    }
    if (neighbors.size) songs.set(seed, neighbors);
  }
  return { songs, revision: createHash('sha256').update(raw).digest('hex').slice(0, 16) };
}

// Load once at startup. A missing or broken experiment must never interrupt playback.
export function loadIndex(path?: string) {
  if (!path) return;
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 3_000_000) throw new Error('Invalid snapshot');
    return parseAudioIndex(readFileSync(path, 'utf8'));
  } catch {
    console.warn('[PlayNext] Ignoring unavailable or invalid audio snapshot');
    return;
  }
}

// The worker replaces one small file at a time. Read once per request so the
// selected neighbors and cache revision always describe the same generation.
export async function audioForSeed(
  path: string | undefined,
  id: string,
  fallback: ReturnType<typeof loadIndex>
) {
  if (!path || !validId(id)) return;
  try {
    const raw = await readFile(`${path}.d/${id}.json`, 'utf8');
    if (raw.length > 4096) throw Error('Oversized seed');
    const index = parseAudioIndex(raw);
    if (index.songs.size === 1 && index.songs.has(id))
      return { neighbors: index.songs.get(id)!, revision: index.revision };
  } catch {
    // Not yet indexed, or invalid. Keep the previous pilot where available.
  }
  const neighbors = fallback?.songs.get(id);
  if (neighbors) return { neighbors, revision: fallback!.revision };
}

const spelling = (name: string) =>
  cleanTitle(name)
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/([aeiou])\1+/g, '$1');

// Compare against the typical neighbor once per seed. Sparse lists lack a stable baseline.
export function audioBaseline(neighbors?: ReadonlyMap<string, number>) {
  if (!neighbors || neighbors.size < 6) return;
  const scores = [...neighbors.values()].sort((a, b) => a - b);
  return scores[Math.floor(scores.length / 2)];
}

export function audioMatch(
  seed: SongEntry,
  song: SongEntry,
  similarity?: number,
  baseline?: number
) {
  if (
    !similarity ||
    !seed.language ||
    seed.language === 'unknown' ||
    seed.language !== song.language
  )
    return;
  const title = spelling(seed.name);
  const duplicate =
    similarity >= 0.97 &&
    seed.duration > 0 &&
    song.duration > 0 &&
    Math.abs(seed.duration - song.duration) <= 4 &&
    title.length >= 5 &&
    title === spelling(song.name);
  const standout =
    baseline !== undefined && similarity >= 0.85 && seed.isVariant === song.isVariant
      ? Math.min(9, Math.max(0, Math.round((similarity - baseline) * 200)))
      : 0;
  return {
    duplicate,
    standout,
    discover: similarity >= 0.92 && seed.isVariant === song.isVariant,
    bonus: Math.min(24, Math.round((similarity - 0.8) * 150)),
  };
}

// Only independent editorial labels vote. Never propagate a prediction through the graph.
export function audioMood(
  neighbors: ReadonlyMap<string, number> | undefined,
  labels: ReadonlyMap<string, string>
) {
  const votes = new Map<string, number>();
  let total = 0;
  let count = 0;
  for (const [id, score] of neighbors ?? []) {
    const mood = labels.get(id);
    if (score < 0.85 || !mood || mood === 'devotional' || mood === 'retro') continue;
    const weight = score - 0.8;
    votes.set(mood, (votes.get(mood) ?? 0) + weight);
    total += weight;
    count++;
  }
  if (count < 3) return;
  const winner = [...votes].sort((a, b) => b[1] - a[1])[0]!;
  if (winner[1] >= total * 0.67) return winner[0];
  for (const [energy, group] of [
    ['soft', ['sad', 'chill', 'romantic']],
    ['energetic', ['party', 'workout']],
  ] as const) {
    if (group.reduce((sum, label) => sum + (votes.get(label) ?? 0), 0) >= total * 0.8)
      return energy;
  }
  return;
}

export function reserveSimilarity(seed: SongEntry, song: SongEntry, score?: number) {
  if (!score || !seed.language || seed.language === 'unknown' || seed.language !== song.language)
    return false;
  if (seed.isVariant === song.isVariant) return score >= 0.9;
  // A sparse alternate-version queue may use similar originals, never the reverse.
  return (
    seed.isVariant &&
    !song.isVariant &&
    /\b(slowed|reverb|lo-?fi|reprise|acoustic|unplugged)\b/i.test(seed.name) &&
    score >= 0.9
  );
}
