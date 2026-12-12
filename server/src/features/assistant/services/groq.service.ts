import { MOODS } from '../../music/services/moods';
import { validateSelection, type Selection } from './music.logic';

const tool = {
  type: 'function',
  function: {
    name: 'select_music',
    description:
      'Search the music catalog. Use English spellings. Omit unspecified fields. Set playlist only for explicit playlist creation. For recommendations based on taste use personal alone.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        artists: { type: 'array', items: { type: 'string' }, maxItems: 4 },
        title: { type: 'string' },
        language: { type: 'string' },
        mood: { type: 'string', enum: MOODS.map((m) => m.key) },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
        excludeRecentDays: { type: 'integer', minimum: 1, maximum: 365 },
        playlist: { type: 'string' },
        personal: { type: 'boolean' },
      },
    },
  },
};

export async function suggestMusic(text: string, previous?: Selection) {
  const key = process.env.GROQ_API_KEY;
  if (!key) return null;
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(6500),
    body: JSON.stringify({
      model: 'openai/gpt-oss-20b',
      max_completion_tokens: 1024,
      tools: [tool],
      tool_choice: 'auto',
      messages: [
        {
          role: 'system',
          content:
            'Interpret English, Hindi or Hinglish music requests only. Call select_music once. Preserve all explicit constraints, including names. If unsupported, do not call a tool.',
        },
        { role: 'user', content: text },
        ...(previous
          ? [
              {
                role: 'user',
                content:
                  'No matches for ' +
                  JSON.stringify(previous) +
                  '. Retry only to correct a spelling or transliteration. Keep all filters.',
              },
            ]
          : []),
      ],
    }),
  });
  if (!response.ok) throw new Error('Music interpretation unavailable');
  const body = (await response.json()) as {
    choices?: { message?: { tool_calls?: { function: { name: string; arguments: string } }[] } }[];
  };
  const calls = body.choices?.[0]?.message?.tool_calls;
  if (calls?.length !== 1 || calls[0]?.function.name !== 'select_music') return null;
  return validateSelection(JSON.parse(calls[0].function.arguments));
}
