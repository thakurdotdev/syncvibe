import { it, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { complete, providerRetrySeconds } from './groq.service';

const payload = { tools: [{ type: 'function' }], messages: [{ role: 'user', content: 'test' }] };
const ok = () => Response.json({ choices: [{ finish_reason: 'tool_calls', message: {} }] });
const busy = (retry?: string, status = 429) =>
  new Response(null, { status, headers: retry ? { 'Retry-After': retry } : {} });
function setup(t: TestContext, responses: Response[], backup = '') {
  const env = { ...process.env };
  process.env.GROQ_API_KEY = 'test';
  process.env.GROQ_FALLBACK_MODEL = backup;
  t.after(() => {
    for (const name of ['GROQ_API_KEY', 'GROQ_FALLBACK_MODEL']) {
      if (env[name] === undefined) delete process.env[name];
      else process.env[name] = env[name];
    }
  });
  const calls: Record<string, unknown>[] = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    calls.push(JSON.parse(options.body));
    return responses.shift()!;
  });
  return calls;
}
const run = () => complete(payload, AbortSignal.timeout(2500));

it('retries a short limit once without changing inference or repeating an action', async (t) => {
  const calls = setup(t, [busy('0.005'), ok()]);
  assert.equal((await run())?.finish_reason, 'tool_calls');
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], calls[0]);
});
it('bounds retries and does not retry validation, authorization or unspecified rate limits', async (t) => {
  const calls = setup(t, [busy('0'), busy('0'), busy('0', 400), busy('0', 401), busy()]);
  for (let i = 0; i < 4; i++) assert.equal(await run(), null);
  assert.equal(calls.length, 5);
});
it('switches only on a capacity failure and keeps the original messages and tools', async (t) => {
  const calls = setup(t, [busy(undefined, 503), ok()], 'overflow');
  assert.equal((await run())?.finish_reason, 'tool_calls');
  assert.equal(calls.length, 2);
  assert.equal(calls[1]?.model, 'overflow');
  assert.deepEqual(calls[1]?.messages, payload.messages);
  assert.deepEqual(calls[1]?.tools, payload.tools);
  assert.equal(calls[1]?.reasoning_effort, undefined);
});
it('interrupts a retry when the voice turn ends', async (t) => {
  const calls = setup(t, [busy('0.1')]);
  const controller = new AbortController();
  const task = complete(payload, controller.signal);
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  await assert.rejects(task, { name: 'AbortError' });
  assert.equal(calls.length, 1);
});
it('honors long cooldowns across turns and restores the primary when capacity returns', async (t) => {
  let now = Date.now() + 1000;
  t.mock.method(Date, 'now', () => now);
  const calls = setup(
    t,
    [busy('30'), ok(), ok(), busy(new Date(now + 60000).toUTCString()), ok()],
    'overflow'
  );
  await run();
  assert.equal(providerRetrySeconds(), 0);
  await run();
  assert.deepEqual(
    calls.map((c) => c.model),
    ['openai/gpt-oss-20b', 'overflow', 'overflow']
  );
  delete process.env.GROQ_FALLBACK_MODEL;
  assert.equal(providerRetrySeconds(), 30);
  assert.equal(await run(), null);
  assert.equal(calls.length, 3);
  now += 31000;
  assert.equal(await run(), null);
  assert.equal(providerRetrySeconds(), 29);
  now += 30000;
  assert.equal((await run())?.finish_reason, 'tool_calls');
  assert.equal(calls.at(-1)?.model, 'openai/gpt-oss-20b');
});
