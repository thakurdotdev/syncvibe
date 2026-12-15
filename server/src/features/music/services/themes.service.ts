import { QueryTypes } from 'sequelize';
import sequelize from '@/utils/sequelize';
import {
  affinity,
  nearestThemes,
  themeKeys,
  themeLabel,
  themesOf,
  unitVector,
  type Meaning,
} from './themes.logic';

import { geminiEnabled, geminiVersion, indexGemini } from './gemini.service';

const VERSION = 'themes-1';
const model = process.env.MUSIC_EMBEDDING_MODEL?.trim();
const port = Number(process.env.MUSIC_EMBEDDING_PORT);
const enabled = Boolean(model && Number.isInteger(port) && port > 0 && port <= 65535);
const version = enabled ? VERSION + ':' + model : VERSION;
let anchors: Promise<number[][]> | undefined;
let retryAt = 0;
function descriptions(modelName: string) {
  return (anchors ??= embed(
    themeKeys.map((k) => 'A song about ' + themeLabel(k)),
    modelName,
    port
  ).catch((error) => {
    anchors = undefined;
    throw error;
  }));
}

// Only explicit descriptions from the search bar can take this path. Ask's private
// transcription and the listener's profile stay outside the embedding service.
export async function inferDescription(description: string) {
  if (!enabled || !model || Date.now() < retryAt) return [];
  try {
    const [labels, vector] = await Promise.all([
      descriptions(model),
      embed([description], model, port, 650),
    ]);
    return nearestThemes(vector[0]!, labels);
  } catch {
    return [];
  }
}

async function embed(input: string[], modelName: string, localPort: number, timeout = 10000) {
  const response = await fetch(`http://127.0.0.1:${localPort}/v1/embeddings`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelName, input }),
  });
  if (!response.ok) throw new Error('Embedding service unavailable');
  const body = (await response.json()) as { data?: { embedding: unknown; index: number }[] };
  if (!Array.isArray(body.data) || body.data.length !== input.length)
    throw new Error('Incomplete embeddings');
  const vectors = body.data
    .sort((a, b) => a.index - b.index)
    .map((item, i) => {
      const vector = unitVector(item.embedding);
      if (item.index !== i || !vector) throw new Error('Invalid embedding');
      return vector;
    });
  if (vectors.some((v) => v.length !== vectors[0]!.length))
    throw new Error('Incompatible embeddings');
  return vectors;
}

// Compare against the original timestamp at write and read time. A corrected or reported
// lyric immediately stops contributing even if an old batch is still being embedded.
export async function indexMeanings(onIndexed?: (id: string) => Promise<void>) {
  const useModel = enabled && Date.now() >= retryAt;
  const rows = await sequelize.query<{ id: string; stamp: string; lyrics: string }>(
    `
    SELECT l.song_id AS id,l.fetched_at::text AS stamp,
      left(coalesce((SELECT string_agg(line->>'text',' ' ORDER BY n)
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(l.lines)='array' THEN l.lines END)
          WITH ORDINALITY AS lines(line,n)),l.plain_text,''),16000) AS lyrics
    FROM song_lyrics l LEFT JOIN song_themes m ON m.song_id=l.song_id
    WHERE l.kind <> 'none' AND (m.lyrics_at IS DISTINCT FROM l.fetched_at OR ($refresh AND m.version <> $version AND m.version <> $preserve))
    ORDER BY (m.lyrics_at IS DISTINCT FROM l.fetched_at) DESC,l.fetched_at DESC,l.song_id
    LIMIT $batch`,
    {
      type: QueryTypes.SELECT,
      bind: {
        version,
        preserve: enabled ? version : geminiVersion,
        refresh: !enabled || useModel,
        batch: useModel ? 8 : 64,
      },
    }
  );
  if (!rows.length) return 60000;
  let vectors: number[][] | undefined;
  let labelsByTheme: number[][] | undefined;
  if (useModel && model) {
    try {
      labelsByTheme = await descriptions(model);
      vectors = await embed(
        rows.map((row) => row.lyrics.slice(0, 1200)),
        model,
        port
      );
      if (vectors[0]!.length !== labelsByTheme[0]!.length) {
        anchors = undefined;
        vectors = undefined;
        throw new Error('Embedding dimension changed');
      }
    } catch {
      retryAt = Date.now() + 60000;
      console.warn('[Music] Local embedding model unavailable. Using lyric phrases.');
    }
  }
  const batch = rows.map(({ id, stamp, lyrics }, i) => {
    const embedding = vectors?.[i] ?? null;
    const labels = themesOf(lyrics);
    if (embedding && labelsByTheme) labels.push(...nearestThemes(embedding, labelsByTheme));
    return { id, stamp, themes: [...new Set(labels)], embedding };
  });
  const indexed = await sequelize.query<{ song_id: string }>(
    `
    INSERT INTO song_themes(song_id,lyrics_at,version,themes,embedding)
    SELECT b.id,l.fetched_at,$version,b.themes,b.embedding
    FROM jsonb_to_recordset($batch::jsonb) AS b(id text,stamp timestamptz,themes text[],embedding real[])
    JOIN song_lyrics l ON l.song_id=b.id AND l.fetched_at=b.stamp AND l.kind <> 'none'
    ON CONFLICT(song_id) DO UPDATE SET lyrics_at=excluded.lyrics_at,version=excluded.version,
      themes=excluded.themes,embedding=excluded.embedding
    WHERE song_themes.lyrics_at IS DISTINCT FROM excluded.lyrics_at OR song_themes.version<>excluded.version
    RETURNING song_id
  `,
    {
      type: QueryTypes.SELECT,
      bind: { batch: JSON.stringify(batch), version: vectors ? version : VERSION },
    }
  );
  if (onIndexed) await Promise.all(indexed.map((row) => onIndexed(row.song_id)));
  return 2000;
}

export function startMeaningIndex(onIndexed: (id: string) => Promise<void>) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  const run = async () => {
    const delay = await indexMeanings(onIndexed).catch(() => {
      console.warn('[Music] Lyric indexing failed. Retrying in one minute.');
      return 60000;
    });
    if (!stopped) timer = setTimeout(run, delay).unref();
  };
  let geminiTimer: ReturnType<typeof setInterval> | undefined;
  if (!enabled && geminiEnabled()) {
    geminiTimer = setInterval(() => {
      void indexGemini(onIndexed).catch(() => console.warn('[Music] Gemini indexing failed.'));
    }, 61000).unref();
  }
  timer = setTimeout(run, 2000).unref();
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearInterval(geminiTimer);
  };
}

export const currentThemes = `JOIN song_themes m ON m.song_id=s."songId"
  JOIN song_lyrics l ON l.song_id=m.song_id AND l.fetched_at=m.lyrics_at AND l.kind <> 'none'`;

export async function relatedThemes(seed: string, ids: string[]) {
  const scores = new Map<string, number>();
  if (!ids.length) return scores;
  const rows = await sequelize.query<Meaning & { id: string }>(
    `
    SELECT m.song_id AS id,m.themes,m.version,m.embedding FROM songs s ${currentThemes}
    WHERE m.song_id=ANY($ids::text[])`,
    { type: QueryTypes.SELECT, bind: { ids: [seed, ...ids] } }
  );
  const base = rows.find((r) => r.id === seed);
  if (base) for (const row of rows) if (row.id !== seed) scores.set(row.id, affinity(base, row));
  return scores;
}
