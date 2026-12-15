import { QueryTypes } from 'sequelize';
import sequelize from '@/utils/sequelize';
import { nearestThemes, themeKeys, themeLabel, unitVector } from './themes.logic';

const model = 'gemini-embedding-2';
export const geminiVersion = 'themes-1:google/' + model + ':768:v1';
const day = "(now() AT TIME ZONE 'America/Los_Angeles')::date";
const nextDay = '((' + day + " + 1)::timestamp AT TIME ZONE 'America/Los_Angeles')";

function config() {
  const key = process.env.GEMINI_API_KEY?.trim();
  const limit = Number(process.env.MUSIC_GEMINI_DAILY_LIMIT);
  return key && Number.isSafeInteger(limit) && limit > 0 ? { key, limit } : undefined;
}

export function geminiEnabled() {
  return !!config();
}

function vectorOf(values: unknown) {
  return Array.isArray(values) && values.length === 768 ? unitVector(values) : null;
}

// Reserve before sending, including failed attempts. A deploy or overlapping worker
// must respect both the daily allowance and the previous request's cooldown.
async function reserve(limit: number) {
  const rows = await sequelize.query(
    `
    UPDATE music_embedding_budget SET quota_day=${day},
      attempts=CASE WHEN quota_day=${day} THEN attempts+1 ELSE 1 END,
      retry_at=now()+interval '1 minute'
    WHERE provider='gemini' AND retry_at<=now() AND (quota_day<>${day} OR attempts<$limit)
    RETURNING provider`,
    { type: QueryTypes.SELECT, bind: { limit } }
  );
  return rows.length > 0;
}

async function embed(text: string, key: string) {
  let cooldown = "now()+interval '15 minutes'";
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent`,
      {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          model: 'models/' + model,
          content: { parts: [{ text: 'task: sentence similarity | query: ' + text }] },
          outputDimensionality: 768,
        }),
      }
    );
    if (!response.ok) {
      if (response.status >= 400 && response.status < 500) cooldown = nextDay;
      throw new Error();
    }
    const body = (await response.json()) as { embedding?: { values?: unknown } };
    const vector = vectorOf(body.embedding?.values);
    if (!vector) throw new Error();
    return vector;
  } catch {
    await sequelize.query(
      `UPDATE music_embedding_budget SET retry_at=greatest(retry_at,${cooldown}) WHERE provider='gemini'`
    );
    console.warn('[Music] Gemini indexing paused. Lyric phrase search remains available.');
    return null;
  }
}

export async function indexGemini(onIndexed: (id: string) => Promise<void>) {
  const settings = config();
  if (!settings) return;
  const [budget] = await sequelize.query<{ anchors: Record<string, unknown> }>(
    `
    SELECT anchors FROM music_embedding_budget WHERE provider='gemini'
    AND retry_at<=now() AND (quota_day<>${day} OR attempts<$limit)`,
    { type: QueryTypes.SELECT, bind: { limit: settings.limit } }
  );
  if (!budget) return;

  // Only provider-sourced catalog lyrics can leave the server.
  const [song] = await sequelize.query<{ id: string; stamp: string; excerpt: string }>(
    `
    SELECT m.song_id AS id,l.fetched_at::text AS stamp,left(coalesce(
      (SELECT string_agg(line->>'text',' ' ORDER BY n)
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(l.lines)='array' THEN l.lines END)
        WITH ORDINALITY AS lines(line,n)),l.plain_text),1200) AS excerpt
    FROM song_themes m JOIN song_lyrics l ON l.song_id=m.song_id AND l.fetched_at=m.lyrics_at
    WHERE m.version='themes-1' AND l.kind<>'none' AND l.source IN ('lrclib','saavn')
    AND (nullif(trim(l.plain_text),'') IS NOT NULL OR jsonb_path_exists(l.lines, '$[*].text ? (@ like_regex "[^[:space:]]")'))
    ORDER BY l.fetched_at DESC,m.song_id LIMIT 1`,
    { type: QueryTypes.SELECT }
  );
  if (!song?.excerpt?.trim() || !(await reserve(settings.limit))) return;

  const labels: number[][] = [];
  for (const theme of themeKeys) {
    const description = 'A song about ' + themeLabel(theme);
    const name = geminiVersion + ':' + description;
    const cached = vectorOf(budget.anchors[name]);
    if (cached) {
      labels.push(cached);
      continue;
    }
    const vector = await embed(description, settings.key);
    if (vector)
      await sequelize.query(
        `
      UPDATE music_embedding_budget SET anchors=anchors || $entry::jsonb WHERE provider='gemini'`,
        { bind: { entry: JSON.stringify({ [name]: vector }) } }
      );
    return;
  }
  const vector = await embed(song.excerpt, settings.key);
  if (!vector) return;
  const rows = await sequelize.query(
    `
    UPDATE song_themes m SET embedding=$vector::real[],version=$version,
      themes=m.themes || ARRAY(SELECT unnest($extra::text[]) EXCEPT SELECT unnest(m.themes))
    FROM song_lyrics l WHERE m.song_id=$id AND m.version='themes-1' AND m.lyrics_at=$stamp
      AND l.song_id=m.song_id AND l.fetched_at=m.lyrics_at AND l.kind<>'none'
    RETURNING m.song_id`,
    {
      type: QueryTypes.SELECT,
      bind: {
        id: song.id,
        stamp: song.stamp,
        vector,
        version: geminiVersion,
        extra: nearestThemes(vector, labels),
      },
    }
  );
  if (rows.length) await onIndexed(song.id);
}
