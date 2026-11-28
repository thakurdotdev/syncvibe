import { reportProblem } from '@/lib/crashReports';

/**
 * A short timing trace of one slow moment (going back from a chat), sent to the crash reports
 * so the cause can be found from a real phone. It notes when each step happened and the longest
 * stall of the JS thread (timers) and of frames (requestAnimationFrame), then sends one line.
 * A few per app run at most; nothing waits on it.
 */

const RUN_MS = 6000;
const MAX_PER_RUN = 3;
/** A timer this late, or a frame this far from the last, counts as a stall. */
const TICK_MS = 50;

type Trace = {
  name: string;
  start: number;
  marks: Map<string, number>;
  info: string;
  jsGap: { ms: number; at: number };
  frameGap: { ms: number; at: number };
  frames: number;
};

let current: Trace | null = null;
let sent = 0;

const now = () => performance.now();

export const traceStart = (name: string, info = '') => {
  if (current || sent >= MAX_PER_RUN) return;
  const trace: Trace = {
    name,
    start: now(),
    marks: new Map(),
    info,
    jsGap: { ms: 0, at: 0 },
    frameGap: { ms: 0, at: 0 },
    frames: 0,
  };
  current = trace;

  let lastTick = trace.start;
  const tick = () => {
    if (current !== trace) return;
    const t = now();
    const late = t - lastTick - TICK_MS;
    if (late > trace.jsGap.ms) trace.jsGap = { ms: late, at: lastTick - trace.start };
    lastTick = t;
    if (t - trace.start < RUN_MS) setTimeout(tick, TICK_MS);
    else finish(trace);
  };
  setTimeout(tick, TICK_MS);

  let lastFrame = trace.start;
  const frame = () => {
    if (current !== trace) return;
    const t = now();
    trace.frames += 1;
    if (t - lastFrame > trace.frameGap.ms) {
      trace.frameGap = { ms: t - lastFrame, at: lastFrame - trace.start };
    }
    lastFrame = t;
    if (t - trace.start < RUN_MS) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
};

/** Notes when a step happened, the first time it does. */
export const traceMark = (label: string) => {
  const trace = current;
  if (!trace || trace.marks.has(label)) return;
  trace.marks.set(label, now() - trace.start);
};

const finish = (trace: Trace) => {
  if (current !== trace) return;
  current = null;
  sent += 1;
  const ms = (n: number) => `${Math.round(n)}ms`;
  const steps = [...trace.marks].map(([label, at]) => `${label}@${ms(at)}`).join(' ');
  reportProblem({
    kind: 'perf',
    reason: trace.name,
    description: `${steps} | js stall ${ms(trace.jsGap.ms)}@${ms(trace.jsGap.at)} | frame gap ${ms(
      trace.frameGap.ms
    )}@${ms(trace.frameGap.at)} | ${trace.frames} frames`,
    message: trace.info,
  });
};
