import { setTimeout as delay } from 'node:timers/promises';
import { measure } from './timing';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { moodHints } from './privacy.logic';
import { decodeMood, moodTool, withCatalog } from './catalog.mcp';

type Call = { id: string; function: { name: string; arguments: string } };

type Choice = { finish_reason: string; message: { content?: string; tool_calls?: Call[] } };
const primary = 'openai/gpt-oss-20b';
const cooldown = new Map<string, number>();

function models() {
  const backup = process.env.GROQ_FALLBACK_MODEL?.trim();
  return backup && backup !== primary ? [primary, backup] : [primary];
}

function remaining(model: string) {
  return Math.max(0, (cooldown.get(model) ?? 0) - Date.now());
}

export function providerRetrySeconds() {
  return Math.ceil(Math.min(...models().map(remaining)) / 1000);
}

function retryDelay(header: string | null) {
  if (!header?.trim()) return null;
  const ms = /^\d+(?:\.\d+)?$/.test(header)
    ? Number(header) * 1000
    : Date.parse(header) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, Math.ceil(ms)) : null;
}

export async function complete(
  payload: Record<string, unknown>,
  signal: AbortSignal,
  round?: number
) {
  const key = process.env.GROQ_API_KEY;
  if (!key || signal.aborted) return null;
  const available = models();
  // Only retry inference. Tool dispatch and validation stay outside this loop.
  let waited = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    const model = available.toSorted((a, b) => remaining(a) - remaining(b))[0]!;
    const wait = remaining(model);
    if (wait > 0) {
      if (waited || wait > 1000) return null;
      waited = true;
      await delay(wait, undefined, { signal });
      if (remaining(model)) return null;
    }
    if (signal.aborted) return null;
    const done = measure('groq');
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          ...(model.startsWith('openai/gpt-oss-') && { reasoning_effort: 'low' }),
          temperature: 0,
          max_completion_tokens: 384,
          ...payload,
        }),
      });
      if (!response.ok) {
        done(response.status, round);
        void response.body?.cancel().catch(() => {});
        if (response.status !== 429 && response.status !== 503) return null;
        const ms = retryDelay(response.headers.get('retry-after'));
        if (ms !== null) {
          cooldown.set(model, Math.max(cooldown.get(model) ?? 0, Date.now() + ms));
        }
        // With no recovery time, use another capacity pool or fail promptly.
        if (ms === null || ms > 1000) available.splice(available.indexOf(model), 1);
        if (!available.length) return null;
        continue;
      }
      const body = (await response.json()) as { choices?: Choice[] };
      done(response.status, round);
      return body.choices?.[0] ?? null;
    } catch (error) {
      done(signal.aborted ? 'aborted' : 'error', round);
      throw error;
    }
  }
  return null;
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
