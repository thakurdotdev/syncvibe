import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { Op } from 'sequelize';
import Song from '@/models/music/song.model';
import { privateRequest } from './privacy.logic';

type Batch = { items: string[][] } | { queries: string[] };
let request: ((batch: Batch, signal?: AbortSignal) => Promise<unknown>) | undefined;

// One short queue per API process. Catalog indexing yields to interactive lookups.
export function startVoiceIndex() {
  const root = process.env.ASSISTANT_MODEL_DIR;
  if (!root) return;
  // The Python process needs no database, auth or provider credentials.
  const env: NodeJS.ProcessEnv = Object.create(null);
  env.PATH = process.env.PATH;
  env.PYTHONUTF8 = '1';
  const worker = spawn(
    process.env.ASSISTANT_PYTHON || 'python3',
    [resolve('voice-models/worker.py'), root],
    {
      stdio: ['pipe', 'pipe', 'ignore'],
      env,
    }
  );
  const queue: Array<(value: unknown) => void> = [];
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  function stop() {
    if (stopped) return;
    stopped = true;
    request = undefined;
    clearTimeout(timer);
    worker.kill();
    for (const finish of queue.splice(0)) finish(null);
  }
  function unavailable() {
    if (!stopped)
      console.warn('Assistant catalog model unavailable. Continuing with catalog search.');
    stop();
  }
  worker.once('error', unavailable);
  worker.once('exit', unavailable);
  worker.stdin.once('error', unavailable);
  createInterface({ input: worker.stdout }).on('line', (line) => {
    const finish = queue.shift();
    if (!finish) return stop();
    try {
      finish(JSON.parse(line));
    } catch {
      finish(null);
    }
  });
  const submit = async (batch: Batch, signal?: AbortSignal) => {
    if (stopped || signal?.aborted || queue.length >= 4) return null;
    return new Promise<unknown>((done) => {
      const cancel = () => done(null);
      const deadline = setTimeout(unavailable, 30000);
      signal?.addEventListener('abort', cancel, { once: true });
      queue.push((result) => {
        clearTimeout(deadline);
        signal?.removeEventListener('abort', cancel);
        done(result);
      });
      worker.stdin.write(JSON.stringify(batch) + '\n');
    });
  };
  request = submit;
  let cursor = 0;
  async function index() {
    if (stopped) return;
    let delay = 1000;
    try {
      if (!queue.length) {
        const rows = await Song.findAll({
          attributes: ['id', 'songId', 'name', 'albumName', 'artistNames', 'language'],
          where: { id: { [Op.gt]: cursor } },
          order: [['id', 'ASC']],
          limit: 32,
          raw: true,
        });
        const items = rows
          .filter((row) => row.name)
          .map((row) => [
            row.songId,
            [row.name, row.artistNames, row.albumName, row.language]
              .filter(Boolean)
              .join(' · ')
              .slice(0, 320),
          ]);
        const changed = items.length ? await submit({ items }) : 0;
        if (typeof changed === 'number') {
          cursor = rows.at(-1)?.id ?? 0;
          delay = rows.length ? (changed ? 250 : 50) : 300000;
        }
      }
    } catch {
      delay = 30000;
    }
    if (!stopped) timer = setTimeout(index, delay).unref();
  }
  void index();
  return stop;
}

export async function neuralCandidates(
  title: string,
  alternatives: readonly string[],
  signal: AbortSignal
) {
  if (!request || signal.aborted || privateRequest(title)) return [];
  const queries = [...new Set([title, ...alternatives])].slice(0, 5);
  const result = await request({ queries }, AbortSignal.any([signal, AbortSignal.timeout(800)]));
  return Array.isArray(result) &&
    result.length <= 12 &&
    result.every((id) => typeof id === 'string' && id.length <= 64)
    ? (result as string[])
    : [];
}
