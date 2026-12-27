// Run explicitly with node --import tsx src/features/assistant/services/semantic.eval.ts.
// Uses synthetic prompts and real inference. No database, device actions or message delivery.
import { assistantPlan } from './agent.service';

const cases = [
  ['Pause for a moment', 'control', 'pause'],
  ['Gaana rok do', 'control', 'pause'],
  ['अगला गाना चलाओ', 'control', 'next'],
  ['Go back', 'control', 'previous'],
  ['Play here', 'device'],
  ['Volume ko forty percent kar do', 'volume', 40],
  ['What am I listening to?', 'now_playing'],
  ['Stop playing after half an hour', 'timer', 30],
  ['Play Northern Lights from Horizon', 'music', 'Northern Lights'],
  ['Play five romantic Hindi songs', 'music', 5],
  ['Hindi mein', 'follow'],
  ['Don’t skip this song', 'abstain'],
  ['Never send that message', 'abstain'],
  ['Do not play Northern Lights', 'abstain'],
] as const;

async function evaluate() {
  if (!process.env.GROQ_API_KEY)
    throw new Error('Configure the evaluation provider before running.');
  const durations: number[] = [];
  let passed = 0;
  for (const [index, [text, kind, expected]] of cases.entries()) {
    const start = performance.now();
    const select = async () => [{ id: 'fixture' }];
    const result = await assistantPlan(
      text,
      select,
      AbortSignal.timeout(9000),
      async () => [],
      select,
      true,
      true,
      async () => [],
      { hasSelection: true, semantic: true, canFindSimilar: true }
    );
    durations.push(Math.round(performance.now() - start));
    const actual = result?.kind ?? 'abstain';
    const value =
      result?.kind === 'control'
        ? result.action
        : result?.kind === 'timer'
          ? result.minutes
          : result?.kind === 'volume'
            ? result.percent
            : result?.kind === 'music'
              ? (result.filters.title ?? result.filters.limit)
              : undefined;
    const ok = kind === actual && (expected === undefined || expected === value);
    if (ok) passed++;
    console.info({ index, kind, actual, ok });
  }
  durations.sort((a, b) => a - b);
  console.info({
    passed,
    total: cases.length,
    p50: durations[Math.ceil(cases.length * 0.5) - 1],
    p95: durations[Math.ceil(cases.length * 0.95) - 1],
  });
  if (passed !== cases.length) process.exitCode = 1;
}
void evaluate();
