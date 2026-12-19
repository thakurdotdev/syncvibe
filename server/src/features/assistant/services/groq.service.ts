import { measure } from './timing';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { moodHints } from './privacy.logic';
import { decodeMood, moodTool, withCatalog } from './catalog.mcp';

type Call = { id: string; function: { name: string; arguments: string } };

type Choice = { finish_reason: string; message: { content?: string; tool_calls?: Call[] } };
export async function complete(
  payload: Record<string, unknown>,
  signal: AbortSignal,
  round?: number
) {
  const key = process.env.GROQ_API_KEY;
  if (!key || signal.aborted) return null;
  const done = measure('groq');
  try {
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
    if (!response.ok) {
      done(response.status, round);
      return null;
    }
    const body = (await response.json()) as { choices?: Choice[] };
    done(response.status, round);
    return body.choices?.[0] ?? null;
  } catch (error) {
    done(signal.aborted ? 'aborted' : 'error', round);
    throw error;
  }
}

export async function searchWithGroq(
  hints: string[],
  search: (mood: string) => Promise<boolean>,
  artistCount: number
) {
  const key = process.env.GROQ_API_KEY;
  const descriptors = moodHints(hints.join(' '));
  if (!key || !descriptors.length) return null;
  const result = await runSearch(
    moodTool,
    { descriptors, artistCount },
    'Search for the closest mood matching these music keywords. Artists are bound locally.',
    (content) => {
      const mood = decodeMood(content);
      return mood ? { mood } : null;
    },
    ({ mood }) => search(mood)
  );
  return result?.mood ?? null;
}

export async function runSearch<Args extends Record<string, unknown>>(
  tool: Tool,
  request: Record<string, unknown>,
  prompt: string,
  decode: (content: string) => Args | null,
  search: (args: Args) => Promise<boolean>,
  retryMood = true
) {
  const signal = AbortSignal.timeout(4500);
  return withCatalog(tool, decode, search, async (client) => {
    const { tools } = await client.listTools();
    const messages: unknown[] = [
      {
        role: 'system',
        content:
          prompt +
          ' On empty results try one different relevant mood only if inferred. Otherwise abstain.',
      },
      { role: 'user', content: JSON.stringify(request) },
    ];
    let previous: Args | null = null;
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
      const args = decode(call.function.arguments);
      if (!args || JSON.stringify(args) === JSON.stringify(previous) || signal.aborted)
        return previous;
      const result = await client.callTool({ name: call.function.name, arguments: args });
      if (result.isError) throw new Error('Catalog unavailable');
      const item = Array.isArray(result.content) && result.content[0];
      if (item?.text === 'found') return args;
      if (item?.text !== 'empty') return null;
      if (!retryMood) return args;
      previous = args;
      messages.push(
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: call.id,
              type: 'function',
              function: { name: 'search_catalog', arguments: JSON.stringify(args) },
            },
          ],
        },
        { role: 'tool', tool_call_id: call.id, content: 'empty' }
      );
    }
    return previous;
  });
}
