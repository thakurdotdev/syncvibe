import { turnId } from './turn';
// Keep diagnostics opt-in. Never include prompts, tool arguments, user IDs or provider bodies.
export function measure(stage: 'groq' | 'catalog' | 'mcp' | 'lookups' | 'plan') {
  const id = turnId();
  const start = performance.now();
  return (status: number | 'error' | 'aborted' | 'ok', round?: number) => {
    if (process.env.ASSISTANT_TIMINGS !== '1') return;
    console.info('[assistant]', {
      ...(id && { turn: id }),
      stage,
      status,
      round,
      ms: Math.round(performance.now() - start),
    });
  };
}
