import { MOODS } from '../../music/services/moods';
import { moodHints } from './privacy.logic';

const moods = MOODS.map((m) => m.key);
const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['mood'],
  properties: { mood: { type: 'string', enum: ['', ...moods] } },
};

export function decodeMood(content: string) {
  try {
    const data: unknown = JSON.parse(content);
    if (!data || typeof data !== 'object' || !('mood' in data) || Object.keys(data).length !== 1)
      return null;
    return typeof data.mood === 'string' && moods.includes(data.mood) ? data.mood : null;
  } catch {
    return null;
  }
}

export async function suggestMood(hints: string[]): Promise<string | null> {
  const key = process.env.GROQ_API_KEY;
  // Rebuild the allowlist at the network boundary even if a future caller supplies raw text.
  const descriptors = moodHints(hints.join(' '));
  if (!key || !descriptors.length) return null;
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(3500),
    body: JSON.stringify({
      model: 'openai/gpt-oss-20b',
      temperature: 0,
      reasoning_effort: 'low',
      max_completion_tokens: 384,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'music_mood', strict: true, schema },
      },
      messages: [
        {
          role: 'system',
          content:
            'Choose the closest music mood from the supplied keywords. Use an empty string if unsure.',
        },
        { role: 'user', content: JSON.stringify({ descriptors }) },
      ],
    }),
  });
  if (!response.ok) throw new Error('Music interpretation unavailable');
  const body = (await response.json()) as {
    choices?: { message?: { content?: string }; finish_reason?: string }[];
  };
  const choice = body.choices?.[0];
  if (choice?.finish_reason !== 'stop' || !choice.message?.content) return null;
  return decodeMood(choice.message.content);
}
