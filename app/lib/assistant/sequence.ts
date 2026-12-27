import type { Music } from './actions';

type Request = { description?: string; name: string; minutes?: number };

// Only literal, ordered music clauses can authorize writes. A model cannot append steps.
export function parseSequence(input: string): Request | 'invalid' | null {
  const text = input
    .trim()
    .replace(/[.!?।]+$/, '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:please|can you|could you) /i, '');
  if (!/^(?:create|make|save|play) /i.test(text)) return null;
  const timer = text.match(
    /(?:,? (?:and |then )?(?:stop after |set (?:a )?sleep timer (?:for )?)| for )(\d{1,3}) (?:minutes?|mins?)$/i
  );
  const body = timer ? text.slice(0, timer.index) : text;
  const play = body.match(
    /,? (?:and |then |and then )?play (?:it|them|the playlist)(?: please)?$/i
  );
  const chain = /\bsave (?:it|them|this|these|the playlist) as\b/i.test(text);
  const multi = /\b(?:create|make)\b.*\bplaylist\b.*\bplay (?:it|the playlist)\b/i.test(text);
  if (!play) return (chain && !/^save /i.test(text)) || multi ? 'invalid' : null;
  const before = body.slice(0, play.index);
  if (!chain && !multi) return null;
  if (
    (timer && !Number(timer[1])) ||
    /\b(?:no|not|never|don['’]?t|unless|if|instead|preview|suggest|share|send|invite|delete|remove|room|message|cancel|pause|queue|volume|timer|stop|nahi|mat|or|but)\b|मत|नहीं/iu.test(
      before
    )
  )
    return 'invalid';
  const options = timer ? { minutes: Number(timer[1]) } : {};
  const reuse = before.match(/^save (?:these|them|this|it) as (.+)$/i);
  const create = before.match(
    /^(?:make|create|play) (?:a |my )?(.+?)(?:,? (?:and |then )?save (?:it|them|this|these|the playlist) as | (?:named|called) )(.+)$/i
  );
  if (!reuse && !create) {
    if (chain) return 'invalid';
    if (!timer) return null;
    const unnamed = before.match(/^(?:make|create) (?:a )?(.+?\bplaylist\b.*|playlist(?: .+)?)$/i);
    if (!unnamed || /\b(?:named|called|save|add|then)\b/i.test(before)) return 'invalid';
    return { description: unnamed[1], name: 'My mix', ...options };
  }
  let name = (reuse?.[1] ?? create![2]!).trim();
  let description = create?.[1];
  if (description && !chain) {
    const suffix = name.match(/^(.+?) ((?:with|of|by) .+)$/i);
    if (suffix) {
      name = suffix[1]!;
      description += ' ' + suffix[2];
    }
  }
  if (
    !/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} '’.-]{0,79}$/u.test(name) ||
    /\b(?:play|save|then|and|skip|avoid|except|without|after|before|add)\b/i.test(name)
  )
    return 'invalid';
  if (
    description &&
    (!/\b(?:playlist|songs|tracks|music)\b/i.test(description) ||
      /\b(?:save|play|then|add|named|called)\b/i.test(description))
  )
    return 'invalid';
  return { name, description, ...options };
}

type Step =
  | { kind: 'save'; name: string; requestId: string }
  | { kind: 'play' }
  | { kind: 'timer'; minutes: number };
export type MusicRun = {
  music: Music;
  steps: Step[];
  savedAs?: string;
  playing: boolean;
  timerMinutes?: number;
  destinationId?: string;
};
export function planSteps(
  music: Music,
  options: {
    save?: { name: string; requestId: string };
    play: boolean;
    minutes?: number;
    savedAs?: string;
  }
): MusicRun {
  const { save, play, minutes, savedAs } = options;
  if (!music.songs.length || music.songs.some((song) => !song.id))
    throw new Error('No playable songs.');
  if (
    minutes !== undefined &&
    (!play || !Number.isInteger(minutes) || minutes < 1 || minutes > 999)
  )
    throw new Error('Choose a timer between 1 and 999 minutes.');
  const steps: Step[] = [];
  if (save && save.name.toLowerCase() !== savedAs?.toLowerCase())
    steps.push({ kind: 'save', ...save });
  if (play) steps.push({ kind: 'play' });
  if (minutes) steps.push({ kind: 'timer', minutes });
  return { music, steps, savedAs, playing: false };
}

type Effects = {
  onAcknowledged?: () => void;
  active: () => boolean;
  blocked: (timed: boolean) => string | null;
  save: (name: string, requestId: string) => Promise<void>;
  play: () => Promise<boolean>;
  timer: (minutes: number) => boolean | Promise<boolean>;
};

// Shift only acknowledged steps. A retry resumes the same run with its original save key.
export async function executeSteps(run: MusicRun, fx: Effects) {
  const timed = run.steps.some((step) => step.kind === 'timer');
  const count = run.music.songs.length;
  const receipt = () =>
    run.savedAs
      ? 'Saved ' + run.savedAs + ' (' + count + (count === 1 ? ' song). ' : ' songs). ')
      : '';
  let timer = '';
  while (run.steps.length && fx.active()) {
    const step = run.steps[0]!;
    if (run.steps.some((s) => s.kind === 'play') || timed) {
      const reason = fx.blocked(timed);
      if (reason) return { error: receipt() + reason };
    }
    try {
      if (step.kind === 'save') {
        await fx.save(step.name, step.requestId);
        run.savedAs = step.name;
      } else if (step.kind === 'play') {
        if (!(await fx.play())) throw new Error();
        run.playing = true;
      } else {
        if (!run.playing || !(await fx.timer(step.minutes))) throw new Error();
        run.timerMinutes = step.minutes;
        timer = 'Sleep timer set for ' + step.minutes + ' minutes.';
      }
    } catch {
      if (!fx.active()) return;
      if (step.kind === 'save')
        return { error: 'Couldn’t confirm the playlist save. Say “retry” to check again.' };
      if (step.kind === 'play')
        return {
          error:
            receipt() +
            'Couldn’t confirm playback.' +
            (timed ? ' Timer not set.' : '') +
            ' Say “retry” to try again.',
        };
      return {
        error:
          receipt() +
          'Couldn’t verify the sleep timer. Say “retry” while the selection is playing.',
      };
    }
    run.steps.shift();
    fx.onAcknowledged?.();
  }
  if (fx.active()) return { message: (receipt() + timer).trim() };
}
