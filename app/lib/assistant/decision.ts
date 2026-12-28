import type { Recognition } from '@/modules/assistant-voice';
import type { Plan } from './actions';

export type InputQuality =
  | 'typed'
  | 'strong'
  | 'ordinary'
  | 'unscored'
  | 'weak'
  | 'conflict'
  | 'wording';
const strong = 0.8;
const minimum = 0.55;
const competingGap = 0.2;

const comparable = (s: string) =>
  s
    .trim()
    .replace(/[.!।]+$/, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
const valid = (score: number) => Number.isFinite(score) && score >= 0 && score <= 1;

// Confidence belongs to one final utterance. Never carry it across turns or use a model's score.
export function assessSpeech(
  results: readonly Recognition[],
  equivalentRequest?: (a: Recognition, b: Recognition) => boolean | 'wording',
  lastPartial?: string,
  ownerMode = false,
  familiarPlayback = false
): InputQuality {
  const first = results[0];
  if (!first?.text.trim()) return 'weak';
  const score = first.confidence;
  if (score != null && !valid(score)) return 'weak';
  // A matching live transcript supports the final result, but can never replace one.
  const stable = !!lastPartial && comparable(lastPartial) === comparable(first.text);
  // Only an already resolved, familiar track can corroborate a low score.
  // Check competing transcripts below even when they also scored poorly.
  const low = score != null && score < minimum;
  if (low && (!familiarPlayback || (lastPartial && !stable))) return 'weak';
  const gap = stable && score != null && score >= strong ? 0.12 : competingGap;
  let wording = false;
  for (const other of results.slice(1)) {
    if (!other.text.trim()) continue;
    const alt = other.confidence;
    if (
      !low &&
      alt != null &&
      valid(alt) &&
      (alt < minimum || (score != null && alt < score - gap))
    )
      continue;
    if (comparable(first.text) === comparable(other.text)) continue;
    const agreement = equivalentRequest?.(first, other);
    if (!agreement) return 'conflict';
    if (agreement === 'wording') wording = true;
  }
  if (wording) return 'wording';
  if (low) return 'ordinary';
  // Promote a stable owner transcript only after checking every competing result.
  if (stable && (score == null || ownerMode)) return 'strong';
  return score == null ? 'unscored' : score >= strong ? 'strong' : 'ordinary';
}

type Direct = Exclude<Plan['kind'], 'music' | 'draft'>;
export type Action =
  | {
      kind: Direct | 'device' | 'queue' | 'retry' | 'routine' | 'sequence' | 'followUp';
    }
  | { kind: 'library'; matches: number }
  | { kind: 'music'; autoplay: boolean; playbackOnly: boolean }
  | { kind: 'draft'; voiceSafe: boolean; multiple: boolean; exact: boolean }
  | { kind: 'quickMessage'; familiar: boolean; verified: boolean };

type Decision =
  | { mode: 'clarify'; reason: 'weak' | 'conflict' }
  | {
      mode: 'review';
      reason:
        | 'playlist-choice'
        | 'room'
        | 'preview'
        | 'manual'
        | 'uncertain-recipient'
        | 'unverified-speech'
        | 'unsupported';
    }
  | { mode: 'ask'; reason: 'choose-recipient' | 'confirm-message' }
  | { mode: 'execute'; reason: 'explicit' | 'verified-message' };

export function uncertain(input: InputQuality) {
  return input === 'weak' || input === 'conflict' || input === 'wording';
}

// Keep reasons fixed and free of names and transcripts. New plan kinds must opt into execution.
export function decide(input: InputQuality, action: Action): Decision {
  if (input === 'wording') {
    if (action.kind !== 'draft') return { mode: 'clarify', reason: 'conflict' };
    return action.voiceSafe && action.exact
      ? { mode: 'ask', reason: 'confirm-message' }
      : { mode: 'review', reason: 'unverified-speech' };
  }
  if (action.kind === 'draft' && (input === 'weak' || input === 'conflict'))
    return { mode: 'review', reason: 'unverified-speech' };
  if (input === 'weak' || input === 'conflict') {
    if (action.kind === 'music' && action.playbackOnly)
      return { mode: 'review', reason: 'unverified-speech' };
    return { mode: 'clarify', reason: input };
  }
  switch (action.kind) {
    case 'quickMessage':
      if (input !== 'strong') return { mode: 'review', reason: 'unverified-speech' };
      return action.familiar && action.verified
        ? { mode: 'execute', reason: 'verified-message' }
        : { mode: 'review', reason: 'uncertain-recipient' };
    case 'draft': {
      if (input === 'typed' || !action.voiceSafe) return { mode: 'review', reason: 'manual' };
      const choose = action.multiple && !(input === 'strong' && action.exact);
      return { mode: 'ask', reason: choose ? 'choose-recipient' : 'confirm-message' };
    }
    case 'library':
      return action.matches === 1
        ? { mode: 'execute', reason: 'explicit' }
        : { mode: 'review', reason: 'playlist-choice' };
    case 'music':
      return action.autoplay
        ? { mode: 'execute', reason: 'explicit' }
        : { mode: 'review', reason: 'preview' };
    case 'create_room':
    case 'host_room':
    case 'saved_rooms':
    case 'invite':
    case 'cohost':
      return { mode: 'review', reason: 'room' };
    case 'device':
    case 'queue':
    case 'retry':
    case 'routine':
    case 'sequence':
    case 'followUp':
    case 'timer':
    case 'control':
    case 'now_playing':
      return { mode: 'execute', reason: 'explicit' };
    default:
      action satisfies never;
      return { mode: 'review', reason: 'unsupported' };
  }
}
