import { moodHints } from './privacy.logic';
import { decodeMood, withCatalog } from './catalog.mcp';

type Call = { id: string; function: { name: string; arguments: string } };

type Choice = { finish_reason: string; message: { content?: string; tool_calls?: Call[] } };
export async function complete(payload: Record<string, unknown>, signal: AbortSignal) {
  const key = process.env.GROQ_API_KEY;
  if (!key || signal.aborted) return null;
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'openai/gpt-oss-20b',
      temperature: 0,
      reasoning_effort: 'low',
      max_completion_tokens: 384,
      ...payload,
    }),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { choices?: Choice[] };
  return body.choices?.[0] ?? null;
}

export async function searchWithGroq(
  hints: string[],
  search: (mood: string) => Promise<boolean>,
  artistCount: number
) {
  const key = process.env.GROQ_API_KEY;
  const descriptors = moodHints(hints.join(' '));
  if (!key || !descriptors.length) return null;
  const signal = AbortSignal.timeout(4500);
  return withCatalog(search, async (client) => {
    const { tools } = await client.listTools();
    const messages: unknown[] = [
      {
        role: 'system',
        content:
          'Search for the closest mood matching these music keywords. Artists are already bound locally. On empty results try one different relevant mood. If unsure, abstain.',
      },
      { role: 'user', content: JSON.stringify({ descriptors, artistCount }) },
    ];
    let previous: string | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      let call: Call | undefined;
      try {
        const choice = await complete(
          {
            tools: tools.map(({ name, description, inputSchema }) => ({
              type: 'function',
              function: { name, description, parameters: inputSchema },
            })),
            messages,
          },
          signal
        );
        if (choice?.finish_reason !== 'tool_calls' || choice.message.tool_calls?.length !== 1)
          return previous;
        call = choice.message.tool_calls[0];
      } catch {
        return previous;
      }
      if (
        !call?.function ||
        call.function.name !== 'search_catalog' ||
        typeof call.id !== 'string' ||
        typeof call.function.arguments !== 'string'
      )
        return previous;
      const mood = decodeMood(call.function.arguments);
      if (!mood || mood === previous || signal.aborted) return previous;
      const result = await client.callTool({ name: call.function.name, arguments: { mood } });
      if (result.isError) throw new Error('Catalog unavailable');
      const item = Array.isArray(result.content) && result.content[0];
      if (item?.text === 'found') return mood;
      if (item?.text !== 'empty') return null;
      previous = mood;
      messages.push(
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: call.id,
              type: 'function',
              function: { name: 'search_catalog', arguments: JSON.stringify({ mood }) },
            },
          ],
        },
        { role: 'tool', tool_call_id: call.id, content: 'empty' }
      );
    }
    return previous;
  });
}
