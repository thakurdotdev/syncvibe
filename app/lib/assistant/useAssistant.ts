import { captureRequest } from './voiceEntry';
import {
  prepareContext,
  adjustPlayer,
  reviewPlaylistEdit,
  type ChangeReview,
} from './agentRuntime';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useChat } from '@/context/SocketContext';
import { findPlaylist, startPlaylist } from './playlistActions';
import { playlistCommand, type PlaylistChoice } from './playlists';
import { queueCommand } from './queue';
import {
  destinationDevice,
  deviceCommand,
  resolveDevice,
  transferConfirmed,
  sameDeviceRequest,
} from './devices';
import { remoteSleep, transferTo, sharedControl, positionMsOf } from '@/lib/player';
import { updateQueue } from './queueActions';
import { AppState, Keyboard } from 'react-native';
import { useFocusEffect, useIsFocused } from 'expo-router';
import axios from 'axios';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { usePlayerStore } from '@/stores/playerStore';
import { voice } from '@/modules/assistant-voice';
import { clearSleepTimer, setSleepTimerMinutes } from '@/stores/sleepTimerStore';
import {
  checkAccess,
  tryQuickMessage,
  control,
  deliver,
  playSelection,
  prepare,
  prepareDraft,
  prepareAgent,
  type Plan,
  refineMusic,
  routineMusic,
  save,
  selectMix,
  type Draft,
  type Music,
  type RoomReview,
} from './actions';
import { bridgeNativeState } from '@/stores/trackPlayerBridge';
import { remoteDeviceOf, sessionState, usePlayerSessionStore } from '@/stores/playerSessionStore';
import { waitForPlayback, watchLateStart } from './playback';
import {
  localCommand,
  musicRequest,
  privateInput,
  compareDictation,
  groundedMessage,
  sameTimedMusic,
  samePlaybackControl,
  shouldPlay,
  titleAlternatives,
} from './commands';
import {
  pendingQuestion,
  questionFor,
  cancelsQuestion,
  failedMusicSearch,
  type PendingQuestion,
  type Question,
  followUp,
  recentSelection,
  remember,
  sameSelection,
} from './conversation';
import * as Crypto from 'expo-crypto';
import TrackPlayer from '@rntp/player';
import { executeSteps, parseSequence, planSteps, type MusicRun } from './sequence';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { resolveRoutine, routineCommand } from './routines';
import { assessSpeech, decide, uncertain, type InputQuality, type Action } from './decision';
import { playlistReply, exactDraftRecipient, reviewDraft, voiceSafeDraft } from './recipients';
import {
  consumeVoiceRequest,
  pendingVoiceRequest,
  readBack,
  discardVoiceRequest,
  listen,
  listenForRequest,
  microphone,
  releaseIdleVoice,
  startVoiceSession,
  type VoiceSession,
} from './speech';

// A backend or proxy error can contain the original input. Only display fixed messages.
function requestError(status?: number, reason?: unknown, retryAfter?: unknown) {
  if (status === 422 && reason === 'ambiguous_track')
    return 'Several recordings match. Say the title with the artist or full album name.';
  if (status === 422 && reason === 'no_matches')
    return 'I couldn’t identify a match. Try adding the artist or album.';
  if (status === 422 && reason === 'unsupported')
    return 'I couldn’t carry out that request. Try one supported action at a time.';
  if (
    (status === 503 || status === 429) &&
    typeof retryAfter === 'string' &&
    /^[1-9]\d{0,2}$/.test(retryAfter)
  ) {
    const seconds = Number(retryAfter);
    return `The assistant is busy. Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;
  }
  if (status === 503) return 'The assistant is temporarily unavailable. Try again shortly.';
  switch (status) {
    case 403:
      return 'Assistant access unavailable.';
    case 404:
      return 'No match found. Check the name.';
    case 422:
      return 'No matching action or music. Try rephrasing your request.';
    case 429:
      return 'Too many requests. Try again in a minute.';
    default:
      return 'Request failed. Check your connection and try again.';
  }
}

type Phase =
  | 'idle'
  | 'starting'
  | 'listening'
  | 'finishing'
  | 'thinking'
  | 'resolving'
  | 'playback'
  | 'saving'
  | 'choices'
  | 'asking'
  | 'choosing'
  | 'readback'
  | 'confirming'
  | 'sending'
  | 'done';
function playbackState(load?: { destinationId?: string }) {
  const destinationId = load?.destinationId;
  if (usePlayerStore.getState().activePlayerMode === 'group') return null;
  const session = sessionState();
  const remote = session.playback;
  // An explicit transfer can still be settling. A matching song on the
  // previous device is not a receipt for the requested destination.
  if (destinationId && remote?.active?.deviceId !== destinationId)
    return { songId: null, playing: false };
  if (!remoteDeviceOf(session)) return bridgeNativeState();
  if (!remote?.activeOnline) {
    if (!load) return null;
    // The shared player starts untargeted loads here when the previous device is offline.
    return destinationId ? { songId: null, playing: false } : bridgeNativeState();
  }
  return {
    songId: remote.song?.id ?? null,
    playing: remote.timeline.playing,
    positionSec: positionMsOf(remote) / 1000,
  };
}

function subscribePlayback(check: () => void) {
  const offPlayer = usePlayerStore.subscribe(check);
  const offSession = usePlayerSessionStore.subscribe(check);
  return () => {
    offPlayer();
    offSession();
  };
}

type Active = () => boolean;
type Task = (active: Active) => Promise<void>;

export function useAssistant(
  userId: number | string | undefined,
  { allowed, ready: canRequest }: { allowed: boolean; ready: boolean },
  aiAvailable: boolean,
  agentEnabled: boolean,
  ownerMode: boolean,
  verify: () => Promise<boolean>
) {
  const { socket } = useChat();
  const focused = useIsFocused();
  function observePlayback(...args: Parameters<typeof waitForPlayback>) {
    return waitForPlayback(
      args[0],
      args[1],
      args[2],
      undefined,
      subscribePlayback,
      pending.current?.signal
    );
  }
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [phase, setPhase] = useState<Phase>('idle');
  const [text, setText] = useState('');
  const voiceRequest = useRef(false);
  const [destination, setDestination] = useState<
    'player' | 'library' | 'control' | 'room' | 'none'
  >('none');
  const [steps, setSteps] = useState<{ label: string; done: boolean }[]>([]);
  const [sending, setSending] = useState<{ recipient: string; body: string } | null>(null);
  const [success, setSuccess] = useState(false);
  const [answer, setAnswer] = useState('');
  const [receipt, setReceipt] = useState<'Done' | 'Requested' | 'For you'>('Done');
  const [error, setError] = useState('');
  const [plan, setPlan] = useState<
    Music | Draft | RoomReview | PlaylistChoice | ChangeReview | null
  >(null);
  // Keep the same form mounted during submission so a failed request preserves edits.
  const [pendingReview, setPendingReview] = useState<typeof plan>(null);
  const [typing, setTyping] = useState(false);
  const turn = useRef('');
  const prepared = useRef<ReturnType<typeof prepareContext> | undefined>(undefined);
  function plannerTurn(active: Active, selection?: Music) {
    const context = prepared.current?.(selection);
    prepared.current = undefined;
    return {
      id: turn.current,
      socket,
      context,
      resolving: () => {
        if (active()) setPhase('resolving');
      },
    };
  }
  const pending = useRef<AbortController | null>(null);

  const [waiting, setWaiting] = useState<PendingQuestion>();
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(
      () => {
        setWaiting(undefined);
        setAnswer('');
        setPlan(null);
        setText('');
        setError('Question expired. Ask again.');
      },
      Math.max(0, waiting.expires - Date.now())
    );
    return () => clearTimeout(timer);
  }, [waiting]);

  const lateStart = useRef<(() => void) | undefined>(undefined);
  const stopWatching = useCallback(() => {
    lateStart.current?.();
    lateStart.current = undefined;
  }, []);
  const retry = useRef<MusicRun | null>(null);

  const forget = useCallback(() => {
    setWaiting(undefined);
    retry.current = null;
    recentSelection.clear();
  }, []);
  function rememberMusic(music: Music, autoplay: boolean, savedAs?: string, minutes?: number) {
    forget();
    recentSelection.save({ ...remember(String(userId), music, autoplay, savedAs), minutes });
  }

  const permissionPending = useRef(false);
  const manualFinish = useRef<VoiceSession | undefined>(undefined);
  const recording = useRef<VoiceSession | undefined>(undefined);

  const cancel = useCallback(() => {
    stopWatching();
    setWaiting(undefined);
    voiceRequest.current = false;
    setSuccess(false);
    setDestination('none');
    setSteps([]);
    setSending(null);
    prepared.current = undefined;
    pending.current?.abort();
    pending.current = null;
    setPendingReview(null);
    setText('');
    setPlan(null);
    setAnswer('');
    setError('');
    recording.current?.cancel();
    recording.current = undefined;
    setPhase('idle');
  }, [stopWatching]);
  // A mode save pauses requests without triggering focus cleanup, which erases the draft.
  const focusGeneration = useRef(0);
  useFocusEffect(
    useCallback(() => {
      const generation = ++focusGeneration.current;
      const incoming = pendingVoiceRequest();
      if (userId && allowed) void voice?.prepare?.().catch(() => {});
      return () => {
        retry.current = null;
        cancel();
        // React can replay focus effects on mount. Leave the incoming recording intact
        // if a replacement effect takes ownership in the same turn.
        queueMicrotask(() => {
          if (generation !== focusGeneration.current) return;
          if (incoming) discardVoiceRequest(incoming);
          releaseIdleVoice();
        });
      };
    }, [cancel, userId, allowed])
  );
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active');
      if (state === 'background' && !permissionPending.current) {
        forget();
        cancel();
      }
    });
    return () => subscription.remove();
  }, [cancel, forget]);

  function edit(value: string) {
    stopWatching();
    setSuccess(false);
    setDestination('none');
    setSteps([]);
    setSending(null);
    setText(value);
    setPlan(null);
    setError('');
    setAnswer('');
  }
  function complete(message: string, label: typeof receipt = 'Done') {
    setReceipt(label);
    setWaiting(undefined);
    setAnswer(message);
    setPhase('done');
  }
  // Answers, previews and unverified outcomes must stay available for review.
  function succeeded(message: string, target: typeof destination = 'none') {
    setDestination(target);
    complete(message);
    setSuccess(voiceRequest.current);
  }
  async function run(
    task: Task,
    progress: 'starting' | 'saving' | 'sending' | 'playback' = 'starting',
    verifyAccess = true
  ) {
    if (pending.current || !userId || !canRequest || !focused || AppState.currentState !== 'active')
      return;
    stopWatching();
    setSuccess(false);
    setDestination('none');
    setSteps([]);
    setSending(null);
    Keyboard.dismiss();
    const controller = new AbortController();
    pending.current = controller;
    setPendingReview(plan);
    const active = () => pending.current === controller;
    setError('');
    if (progress !== 'playback') setPhase(progress);
    try {
      if (verifyAccess && !(await verify())) throw new Error('Assistant access unavailable.');
      if (active()) await task(active);
    } catch (e) {
      if (active())
        setError(
          axios.isAxiosError(e)
            ? requestError(
                e.response?.status,
                e.response?.data?.reason,
                e.response?.headers?.['retry-after']
              )
            : e instanceof Error
              ? e.message
              : 'Please try again.'
        );
    } finally {
      if (active()) {
        prepared.current = undefined;
        pending.current = null;
        setPendingReview(null);
        setPhase((current) => (current === 'done' ? 'done' : 'idle'));
      }
    }
  }

  async function presentDraft(draft: Draft, request: string, input: InputQuality, active: Active) {
    const exact = exactDraftRecipient(localCommand(request), draft);
    const decision = decide(input, {
      kind: 'draft',
      voiceSafe: voiceSafeDraft(draft),
      multiple: draft.people.length > 1,
      exact: !!exact,
    });
    setPlan(draft);
    if (decision.mode === 'ask') {
      const review =
        decision.reason === 'confirm-message' && exact ? { ...draft, people: [exact] } : draft;
      await confirmDraft(review, request, active, input === 'wording');
    }
  }

  async function confirmDraft(draft: Draft, request: string, active: Active, readBody: boolean) {
    const speaker = voice;
    if (!speaker) return;
    const hindi = /[\u0900-\u097f]/.test(request);
    const locale = hindi ? 'hi-IN' : 'en-IN';
    let result;
    try {
      result = await reviewDraft(
        draft,
        hindi,
        async (question, step) => {
          if (!active()) return null;
          setPhase(step === 'choose' ? 'choices' : 'readback');
          setAnswer(
            step === 'confirm' && !readBody
              ? question + '\n' + (draft.song?.name ?? draft.body)
              : question
          );
          const session = startVoiceSession();
          recording.current = session;
          try {
            const spoken = await readBack(session, question, locale);
            if (!active() || !spoken) return null;
            const ready = () => {
              if (active())
                setPhase((current) =>
                  current === 'starting' ? (step === 'choose' ? 'choosing' : 'confirming') : current
                );
            };
            setPhase('starting');
            if (!speaker.prepare) ready();
            return await listen(session, locale, {
              onReady: ready,
              onPartial: ready,
              onEndOfSpeech: () => {
                if (active()) setPhase('finishing');
              },
            });
          } finally {
            session.done();
          }
        },
        readBody
      );
    } catch {
      if (active()) setError('Voice confirmation unavailable. Review the draft below.');
      return;
    }
    if (!active()) return;
    if (result.action === 'cancel') {
      edit('');
      complete('Canceled');
      return;
    }
    if (result.action !== 'send') {
      setError('Nothing sent. Review the draft below.');
      return;
    }
    await checkAccess();
    if (!active()) return;
    setSending({ recipient: result.person.name, body: draft.song?.name || draft.body });
    setPhase('sending');
    await deliver(result.person, draft, active);
    if (active()) edit('');
  }

  async function runMusic(job: MusicRun, active: Active, resume = false) {
    const { music } = job;
    if (music.destination && !job.destinationId)
      job.destinationId = destinationDevice(music.destination, sessionState()).deviceId;
    const onTarget = () =>
      !job.destinationId || sessionState().playback?.active?.deviceId === job.destinationId;
    const selection = { ...music, filters: { ...music.filters, playlist: undefined } };
    setPlan(selection);
    const matching = () => {
      const current = playbackState(job);
      return onTarget() &&
        current?.playing &&
        sameSelection(music.songs, usePlayerStore.getState().playlist, current.songId)
        ? current.songId
        : null;
    };
    const blocked = (timed: boolean) =>
      usePlayerStore.getState().activePlayerMode === 'group'
        ? 'Leave the room to start personal playback.'
        : timed && remoteDeviceOf(sessionState()) && !ownerMode
          ? 'Sleep timers require playback on this phone.'
          : null;
    const labels = { save: 'Save playlist', play: 'Start music', timer: 'Set sleep timer' };
    const steps = job.steps.map((step) => ({ label: labels[step.kind], done: false }));
    if (steps.length > 1) setSteps(steps);
    let awaitingStart = false;
    const outcome = await executeSteps(job, {
      onAcknowledged: () => {
        if (active() && steps.length > 1) {
          const count = steps.length - job.steps.length;
          setSteps(steps.map((step, i) => ({ ...step, done: i < count })));
        }
      },
      active,
      blocked,
      save: async (name, id) => {
        setPhase('saving');
        const canSave = () =>
          active() &&
          (!job.steps.some((step) => step.kind === 'play') ||
            !blocked(job.steps.some((step) => step.kind === 'timer')));
        if (!canSave()) throw new Error();
        await save(name, music.songs, canSave, id, pending.current?.signal);
      },
      play: async () => {
        setPhase('playback');
        const continuing = resume && matching();
        if (!continuing) {
          await playSelection(music, 0, job.destinationId);
        }
        const verified = await observePlayback(
          { songId: continuing || music.songs[0]!.id, action: 'play' },
          () => playbackState(job),
          active
        );
        awaitingStart = !verified && !continuing;
        return verified && onTarget() && (!job.savedAs || !!matching());
      },
      timer: async (minutes) => {
        if (!matching()) return false;
        const remote = remoteDeviceOf(sessionState());
        if (remote) return ownerMode && remoteSleep(minutes, remote.deviceId);
        setSleepTimerMinutes(minutes);
        const native = TrackPlayer.getSleepTimer();
        return native?.type === 'time' && Math.abs(native.remainingSeconds - minutes * 60) <= 2;
      },
    });
    if (!active() || !outcome) return;
    rememberMusic(selection, job.playing, job.savedAs, job.timerMinutes);
    if (outcome.error) {
      retry.current = job;
      setError(outcome.error);
      // A timeout ends the busy state, but audio can still start. Reconcile
      // only this single play request, never resume a chain of side effects.
      if (awaitingStart && steps.length === 1 && !job.savedAs && voiceRequest.current) {
        const song = music.songs[0]!;
        lateStart.current = watchLateStart(
          song.id,
          () => playbackState(job),
          subscribePlayback,
          () => {
            if (retry.current !== job) return;
            rememberMusic(selection, true);
            setError('');
            succeeded('Playing ' + song.name, 'player');
          }
        );
      }
    } else
      succeeded(
        outcome.message ||
          (music.songs.length === 1
            ? 'Playing ' + music.songs[0]!.name
            : 'Playing ' + music.songs.length + ' songs'),
        job.playing ? 'player' : 'library'
      );
  }

  async function playChoice(choice: PlaylistChoice, id: number, active: Active) {
    if (!active() || !pending.current || !userId) return;
    setPhase('thinking');
    const result = await startPlaylist(choice, id, userId, pending.current.signal, socket);
    if (!active() || !result) return;
    if (!result.songs) {
      setPlan(null);
      if (result.completed) succeeded(result.message, 'control');
      else complete(result.message, 'For you');
      return;
    }
    const { songs } = result;
    const current = () =>
      active() &&
      usePlayerStore.getState().activePlayerMode !== 'group' &&
      (!choice.destinationId || sessionState().playback?.active?.deviceId === choice.destinationId);
    const verified = await observePlayback(
      { songId: songs[0]!.id, action: 'play' },
      () => playbackState(choice),
      () => active() && usePlayerStore.getState().activePlayerMode !== 'group'
    );
    if (!active()) return;
    if (!verified || !current())
      throw new Error('Couldn’t confirm playlist playback. Check your player.');
    const music: Music = {
      kind: 'music',
      sourcePlaylistId: id,
      songs,
      filters: { artists: [], limit: Math.min(50, songs.length) },
    };
    setPlan(music);
    rememberMusic(music, true, choice.matches.find((item) => item.id === id)?.name);
    succeeded(result.message, 'player');
  }

  async function askDetail(detail: Question, question: string, active: Active, listenNow = true) {
    const item = pendingQuestion(String(userId), detail, question);
    setWaiting(item);
    setText('');
    setAnswer(question);
    if (!listenNow) return;
    const reply = await askOnce(
      question,
      active,
      detail.kind === 'choice' ? detail.choice : undefined
    );
    if (!active() || !reply || !questionFor(item, String(userId))) return;
    if (uncertain(reply.quality) && !musicClarification(detail)) {
      setTyping(true);
      setError('Check what I heard before continuing.');
      return;
    }
    setWaiting(undefined);
    return reply;
  }

  function musicClarification(detail: Question) {
    return detail.kind === 'clarify' && detail.topic === 'music' && !detail.sleepMinutes;
  }

  async function askOnce(question: string, active: Active, choice?: PlaylistChoice) {
    setAnswer(question);
    if (!voiceRequest.current || !voice || !active() || AppState.currentState !== 'active') return;
    const session = startVoiceSession();
    recording.current = session;
    try {
      setPhase('asking');
      if (
        !(await readBack(session, question, 'en-IN')) ||
        !active() ||
        AppState.currentState !== 'active'
      )
        return;
      setPhase('starting');
      const ready = () => {
        if (active()) setPhase((current) => (current === 'starting' ? 'listening' : current));
      };
      if (!voice.prepare) ready();
      const results = await listenForRequest(session, {
        onReady: ready,
        onPartial: ready,
        onEndOfSpeech: () => {
          if (active()) setPhase('finishing');
        },
      });
      const reply = results?.[0]?.text.trim();
      if (!active() || !results || !reply || privateInput(reply)) return;
      if (followUp(reply)?.kind === 'forget') {
        forget();
        edit('');
        complete('Selection cleared.');
        return;
      }
      if (cancelsQuestion(reply)) {
        setWaiting(undefined);
        edit('');
        complete('Canceled');
        return;
      }
      const quality = assessSpeech(results, (a, b) => {
        if (!choice) return false;
        const index = playlistReply(a.text, choice.matches);
        return index >= 0 && index === playlistReply(b.text, choice.matches);
      });
      setText(reply);
      setAnswer('');
      setPhase('thinking');
      return { text: reply, quality };
    } catch {
      if (active())
        setError(
          choice ? 'Tap a playlist to continue.' : 'Tap the mic to try again, or type a request.'
        );
    } finally {
      session.done();
    }
  }

  async function execute(
    request: string,
    source: InputQuality | ((familiarPlayback?: boolean) => InputQuality),
    active: Active,
    titles?: string[],
    choosing?: PlaylistChoice,
    repeated = false,
    recovered = false
  ): Promise<void> {
    setPhase('thinking');
    if (!pending.current) return;
    if (privateInput(request)) throw new Error('Try a shorter request without private details.');
    const prior = recentSelection.read(String(userId));
    if (!prior) retry.current = null;
    // Skip planning for playback on this phone. A connected player still
    // acknowledges the command, and pending replies stay with their question.
    const local =
      !recovered && !choosing && !waiting && !repeated && source !== 'typed'
        ? localCommand(request, true)
        : null;
    if (
      local?.kind === 'control' &&
      !remoteDeviceOf(sessionState()) &&
      !sessionState().lostRemote &&
      usePlayerStore.getState().activePlayerMode === 'normal'
    ) {
      const evidence = typeof source === 'function' ? source() : source;
      if (!uncertain(evidence)) return applyPlan(local, request, undefined, false, evidence);
    }
    const agent =
      agentEnabled && !choosing && (!waiting || repeated)
        ? await prepareAgent(
            request,
            userId!,
            pending.current.signal,
            titles,
            ownerMode,
            prior?.music,
            undefined,
            plannerTurn(active, prior?.music)
          ).catch((error) => {
            if (!active() || !axios.isAxiosError(error)) throw error;
            const { status, data } = error.response ?? {};
            if (failedMusicSearch(status, data, request)) forget();
            throw error;
          })
        : undefined;
    if (!active()) return;
    // A provider can return NO_MATCH after a complete live transcript. Restore
    // music and read-only recovery without authorizing edits or other actions.
    if (
      recovered &&
      agent?.kind !== 'answer' &&
      agent?.kind !== 'now_playing' &&
      !(
        agent?.kind === 'music' &&
        !agent.filters.playlist &&
        !agent.destination &&
        !agent.sleepMinutes
      )
    ) {
      setTyping(true);
      throw new Error('Check the text and tap send to continue.');
    }
    const input =
      agent?.kind === 'now_playing'
        ? source === 'typed'
          ? 'typed'
          : 'ordinary'
        : typeof source === 'function'
          ? source()
          : source;
    const authorize = (action: Action) => decide(input, action);
    const trusted = !uncertain(input);
    const localFollow = !agent || agent.kind === 'context' ? followUp(request) : undefined;
    if (trusted && localFollow?.kind === 'forget') {
      forget();
      succeeded('Selection cleared.');
      return;
    }
    if (waiting && !repeated) {
      const detail = questionFor(waiting, String(userId));
      if (!detail) throw new Error('Question expired. Ask again.');
      if (cancelsQuestion(request)) {
        setWaiting(undefined);
        edit('');
        complete('Canceled');
        return;
      }
      if (!trusted && !musicClarification(detail)) {
        setError('I missed that. Say your answer again or type it.');
        return;
      }
      if (detail.kind === 'choice') choosing = detail.choice;
      else {
        setWaiting(undefined);
        if (detail.kind === 'name') {
          if (!prior || prior !== detail.selection) throw new Error('Ask for a mix first.');
          return reviewSelectionName(prior.music, request);
        }
        if (!agentEnabled) throw new Error('Assistant mode changed. Ask again.');
        return answerDetail(detail, request);
      }
    }
    if (choosing) {
      const index = playlistReply(request, choosing.matches);
      const item = choosing.matches[index];
      if (!trusted || !item || authorize({ kind: 'library', matches: 1 }).mode !== 'execute') {
        setPlan(choosing);
        setError('Tap a playlist or say its number.');
        return;
      }
      setWaiting(undefined);
      if (input !== 'typed') await checkAccess();
      if (active()) return playChoice(choosing, item.id, active);
      return;
    }
    const dictated = localCommand(request, true);
    if (!agent && trusted && (dictated?.kind === 'control' || dictated?.kind === 'timer')) {
      return applyPlan(dictated, request, undefined, false);
    }
    // Replay is already grounded in this account's selection. Never search for a song called “it”.
    if (trusted && localFollow?.kind === 'replay') {
      if (!prior) throw new Error('Ask for music first. There’s no recent selection.');
      if (input !== 'typed') await checkAccess();
      if (!active()) return;
      if (recentSelection.read(String(userId)) !== prior)
        throw new Error('Selection expired. Ask for music again.');
      return applyPlan({ ...prior.music, preview: false }, request, localFollow.minutes, true);
    }
    if (agent?.kind === 'clarify') {
      const question =
        agent.topic === 'music'
          ? 'What would you like to hear? Say a song, artist or mood.'
          : agent.topic === 'playlist'
            ? agent.action === 'queue'
              ? 'Which playlist should I add to the queue?'
              : agent.action === 'shuffle'
                ? 'Which playlist should I shuffle?'
                : 'Which playlist should I play?'
            : 'Could you rephrase the full request?';
      if (
        dictated?.kind === 'message' ||
        dictated?.kind === 'share' ||
        (agent.topic === 'repeat' && (repeated || input === 'typed'))
      ) {
        setAnswer(question);
        return;
      }
      if (agent.topic === 'repeat') {
        const reply = await askOnce(question, active);
        if (reply && active())
          return execute(
            reply.text,
            reply.quality === 'strong' ? 'ordinary' : reply.quality,
            active,
            undefined,
            undefined,
            true
          );
        return;
      }
      const reply = await askDetail(agent, question, active, !repeated && input !== 'typed');
      if (!reply || !active()) return;
      return answerDetail(agent, reply.text, reply.quality);
    }
    async function answerDetail(
      agent: Extract<Question, { kind: 'clarify' }>,
      reply: string,
      quality = input
    ) {
      if (!pending.current || !active()) return;
      if (agent.topic === 'playlist') {
        if (localCommand(reply, true) || reply.length > 80)
          throw new Error('Try a shorter playlist name.');
        forget();
        const choice = await findPlaylist(
          { action: agent.action, destination: agent.destination, name: reply },
          pending.current.signal
        );
        if (!active()) return;
        if (choice.matches.length !== 1 || playlistReply(reply, choice.matches, 'name') !== 0) {
          setPlan(choice);
          setWaiting(
            pendingQuestion(
              String(userId),
              { kind: 'choice', choice },
              'Which playlist? Say or type its number.'
            )
          );
          return;
        }
        await checkAccess();
        return playChoice(choice, choice.matches[0]!.id, active);
      }
      if (agent.topic === 'music') {
        forget();
        const music = await prepareAgent(
          reply,
          userId!,
          pending.current.signal,
          undefined,
          false,
          undefined,
          { play: agent.play, filters: agent.filters, sleepMinutes: agent.sleepMinutes },
          plannerTurn(active)
        );
        if (!active()) return;
        if (
          music.kind !== 'music' ||
          music.filters.playlist ||
          music.destination ||
          music.sleepMinutes !== (music.preview ? undefined : agent.sleepMinutes) ||
          (!agent.play && !music.preview)
        )
          throw new Error('Try naming a song or artist.');
        return applyPlan(music, reply, music.sleepMinutes, false, quality);
      }
      return execute(reply, quality, active, undefined, undefined, true);
    }
    // Typed requests and successful planner calls have already verified assistant access.
    async function canChangeState() {
      if (!agent && input !== 'typed') await checkAccess();
      return active();
    }
    const literal = !agent || agent.kind === 'context' ? dictated : agent;
    // A tool must never turn a dictated message body into another action.
    if (
      (dictated?.kind === 'message' || dictated?.kind === 'share') &&
      literal?.kind !== dictated.kind
    ) {
      setTyping(true);
      setError('Check the message and recipient before continuing.');
      return;
    }
    if (literal?.kind === 'message' || literal?.kind === 'share') {
      const signal = pending.current.signal;
      const ownerDraft = agent?.kind === 'message' && agent.direct ? agent : undefined;
      const agrees =
        dictated?.kind === 'message' &&
        literal.kind === 'message' &&
        literal.recipient.toLowerCase() === dictated.recipient.toLowerCase() &&
        literal.body === dictated.body;
      if (
        input === 'strong' &&
        (ownerDraft || (agrees && !(agent?.kind === 'message' && agent.direct === false))) &&
        (await tryQuickMessage(request, input, userId!, signal, active, ownerDraft))
      ) {
        if (active()) edit('');
        return;
      }
      if (!active()) return;
      let draft: Draft;
      try {
        draft = await prepareDraft(literal, userId!, signal);
      } catch (cause) {
        if (active()) setTyping(true);
        throw cause;
      }
      if (!active()) return;
      if (
        agent?.kind === 'message' &&
        agent.direct !== undefined &&
        (!agent.direct || !groundedMessage(request, agent))
      ) {
        setPlan(draft);
        return;
      }
      await presentDraft(draft, request, input, active);
      return;
    }
    if (
      !trusted &&
      agent?.kind !== 'music' &&
      agent?.kind !== 'answer' &&
      agent?.kind !== 'now_playing'
    ) {
      // The music-only mode uses the same search endpoint as typed requests.
      if (!agentEnabled && !dictated && input !== 'wording') {
        const result = await prepare(
          request,
          aiAvailable,
          userId!,
          pending.current.signal,
          false,
          titles
        );
        if (active()) return applyPlan(result, request, undefined, false);
        return;
      }
      setTyping(true);
      setError('Check what I heard before continuing.');
      return;
    }
    if (agent?.kind === 'forget') {
      forget();
      succeeded('Selection cleared.');
      return;
    }
    if (agent?.kind === 'retry') {
      if (authorize({ kind: 'retry' }).mode !== 'execute') return;
      const job = retry.current;
      if (!job || !prior || recentSelection.read(String(userId)) !== prior)
        throw new Error('No unfinished music request. Ask for music first.');
      return runMusic(job, active, true);
    }
    if (agent?.kind === 'save_selection') {
      if (!prior || recentSelection.read(String(userId)) !== prior)
        throw new Error('Ask for a mix first.');
      const explicit = followUp(request);
      if (explicit?.kind === 'save' && explicit.name === agent.name && !repeated)
        return savePrior(explicit.name);
      return reviewSelectionName(prior.music, agent.name);
    }
    if (agent?.kind === 'answer') return complete(agent.message);
    if (agent?.kind === 'seek' || agent?.kind === 'volume') {
      const message = await adjustPlayer(agent, active);
      if (active()) succeeded(message, 'control');
      return;
    }
    if (agent?.kind === 'playlist_edit') {
      const review = await reviewPlaylistEdit(agent, pending.current.signal);
      if (active()) setPlan(review);
      return;
    }
    const contextual = !agent || agent.kind === 'context';
    if (
      agent &&
      agent.kind !== 'routine' &&
      agent.kind !== 'follow' &&
      agent.kind !== 'context' &&
      agent.kind !== 'device' &&
      agent.kind !== 'library' &&
      agent.kind !== 'queue' &&
      agent.kind !== 'message' &&
      agent.kind !== 'share'
    ) {
      if (agent.kind === 'music') forget();
      return applyPlan(
        agent,
        request,
        agent.kind === 'music' ? agent.sleepMinutes : undefined,
        false
      );
    }
    if (contextual && /^(?:retry|try again)[.!?]*$/i.test(request.trim())) {
      if (authorize({ kind: 'retry' }).mode !== 'execute') return;
      const job = retry.current;
      if (!job || !prior) throw new Error('No unfinished music request. Ask for music first.');
      return runMusic(job, active, true);
    }
    const library =
      agent?.kind === 'library' ? agent.request : contextual ? playlistCommand(request) : null;
    if (library === 'invalid') throw new Error('Try “Play my Road Trip playlist”.');
    if (library) {
      forget();
      const choice = await findPlaylist(library, pending.current.signal);
      if (!active()) return;
      if (authorize({ kind: 'library', matches: choice.matches.length }).mode === 'execute') {
        if (!(await canChangeState())) return;
        return playChoice(choice, choice.matches[0]!.id, active);
      }
      setPlan(choice);
      if (input !== 'typed' && !repeated) {
        const names = choice.matches.slice(0, 3).map((item) => item.name);
        const question = names.every(
          (n) => n.length <= 36 && !privateInput(n) && /^[\p{L}\p{N}\p{M} .'-]+$/u.test(n)
        )
          ? 'Which playlist? ' +
            names.map((name, i) => i + 1 + ', ' + name).join('. ') +
            '. Say its number.'
          : 'Which playlist? Say a number from the screen.';
        const reply = await askDetail({ kind: 'choice', choice }, question, active);
        if (!reply || !active()) return;
        const index = playlistReply(reply.text, choice.matches);
        if (index < 0) {
          setWaiting(pendingQuestion(String(userId), { kind: 'choice', choice }, question));
          setError('Choose a playlist on screen or say “number” followed by its position.');
          return;
        }
        await checkAccess();
        return playChoice(choice, choice.matches[index]!.id, active);
      }
      setWaiting(
        pendingQuestion(
          String(userId),
          { kind: 'choice', choice },
          'Which playlist? Say or type its number.'
        )
      );
      return;
    }
    const target =
      agent?.kind === 'device'
        ? agent.target
        : contextual
          ? deviceCommand(request, sessionState().devices)
          : null;
    if (target === 'invalid') throw new Error('Try “Play here” or “Play on the other device”.');
    if (target) {
      if (authorize({ kind: 'device' }).mode !== 'execute') return;
      if (!(await canChangeState())) return;
      const inRoom = () =>
        usePlayerStore.getState().activePlayerMode === 'group' ||
        !!useGroupSessionStore.getState().currentGroup ||
        useGroupSessionStore.getState().isRejoining;
      if (inRoom()) throw new Error('Leave the room before moving personal playback.');
      const goal = resolveDevice(target, sessionState());
      if (!goal.already) {
        const reply = await transferTo(goal.device.deviceId, { resume: true, quiet: true });
        if (!active()) return;
        if (!reply?.ok)
          throw new Error(reply?.error || 'No reply. Check your devices before trying again.');
      }
      const confirmed = () => active() && !inRoom() && transferConfirmed(goal, sessionState());
      const playing =
        confirmed() &&
        (!goal.local ||
          (await observePlayback(
            { songId: goal.songId, action: 'resume' },
            bridgeNativeState,
            confirmed
          )));
      if (!active()) return;
      if (!playing || !confirmed())
        throw new Error('Couldn’t confirm playback. Check your devices.');
      succeeded(
        goal.local ? 'Playing on this phone.' : 'Playback set to ' + goal.device.name + '.',
        'control'
      );
      return;
    }
    const queue =
      agent?.kind === 'queue' ? agent.command : contextual ? queueCommand(request) : null;
    if (queue === 'invalid') throw new Error('Try “Play Sanam Re next” or “Remove the next song”.');
    if (queue) {
      if (authorize({ kind: 'queue' }).mode !== 'execute') return;
      if (!(await canChangeState())) return;
      const selection = prior?.music;
      const reference =
        selection?.preview && selection.songs.length === 1 ? selection.songs[0] : undefined;
      const outcome = await updateQueue(
        queue,
        recentSelection.queued(String(userId)) ?? reference,
        socket,
        pending.current.signal
      );
      if (active() && outcome) {
        recentSelection.rememberQueue(String(userId), outcome.reference);
        if (outcome.pendingApproval) complete(outcome.message, 'Requested');
        else succeeded(outcome.message, 'control');
      }
      return;
    }
    const routine =
      agent?.kind === 'routine' ? agent.command : contextual ? routineCommand(request) : null;
    if (routine) {
      if (authorize({ kind: 'routine' }).mode !== 'execute') return;
      if (!(await canChangeState())) return;
      if (
        agent?.kind === 'routine' &&
        (routine.kind === 'forget' || routine.kind === 'replace' || routine.kind === 'remember')
      ) {
        setPlan({
          kind: 'change',
          label: routine.name,
          button:
            routine.kind === 'forget'
              ? 'Forget routine'
              : routine.kind === 'replace'
                ? 'Replace routine'
                : 'Save routine',
          apply: async (signal) => {
            const outcome = await resolveRoutine(
              routine,
              String(userId),
              AsyncStorage,
              () => !signal.aborted,
              prior ? { filters: prior.music.filters, minutes: prior.minutes } : undefined
            );
            if (!outcome || !('message' in outcome)) throw new Error('Check your routines.');
            return outcome.message;
          },
        });
        return;
      }
      const resolved = await resolveRoutine(
        routine,
        String(userId),
        AsyncStorage,
        active,
        prior ? { filters: prior.music.filters, minutes: prior.minutes } : undefined
      );
      if (!active() || !resolved) return;
      if ('message' in resolved) {
        if (routine.kind === 'list' || routine.kind === 'describe') complete(resolved.message);
        else succeeded(resolved.message, 'library');
        return;
      }
      const { filters, minutes } = resolved.routine;
      if (usePlayerStore.getState().activePlayerMode === 'group')
        throw new Error('Leave the room to start a personal routine.');
      if (minutes && !ownerMode && remoteDeviceOf(sessionState()))
        throw new Error('Sleep timers require playback on this phone.');
      forget();
      const music = await routineMusic(filters, pending.current.signal);
      if (!active()) return;
      return runMusic(planSteps(music, { play: true, minutes }), active);
    }
    const sequence = contextual ? parseSequence(request) : null;
    if (sequence === 'invalid')
      throw new Error('Try a playlist name, “play it”, and one optional sleep timer.');
    if (sequence) {
      if (authorize({ kind: 'sequence' }).mode !== 'execute') return;
      if (!sequence.description && (!prior || recentSelection.read(String(userId)) !== prior))
        throw new Error('Ask for music first. There’s no recent selection.');
      if (sequence.description) forget();
      const music = sequence.description
        ? await selectMix(sequence.description, pending.current.signal)
        : prior!.music;
      if (!active()) return;
      return runMusic(
        planSteps(music, {
          save: { name: sequence.name, requestId: Crypto.randomUUID() },
          play: true,
          minutes: sequence.minutes,
          savedAs: sequence.description ? undefined : prior?.savedAs,
        }),
        active,
        !sequence.description
      );
    }
    const follow = agent?.kind === 'follow' ? agent.command : localFollow;
    if (follow && authorize({ kind: 'followUp' }).mode !== 'execute') return;
    if (follow?.kind === 'forget') {
      forget();
      succeeded('Selection cleared.');
      return;
    }
    if (follow?.kind === 'invalid') throw new Error('Try one music change at a time.');
    if (follow && (!prior || recentSelection.read(String(userId)) !== prior))
      throw new Error('Ask for music first. There’s no recent selection.');
    if (follow?.kind === 'needsName' && prior) return reviewSelectionName(prior.music);
    if (follow?.kind === 'save' && prior) return savePrior(follow.name);
    async function savePrior(name: string) {
      if (!prior || recentSelection.read(String(userId)) !== prior)
        throw new Error('Ask for a mix first.');
      setPlan(prior.music);
      if (prior.savedAs?.toLowerCase() === name.toLowerCase()) {
        complete('Already saved as ' + prior.savedAs + '.');
        return;
      }
      const job = planSteps(prior.music, {
        save: { name, requestId: Crypto.randomUUID() },
        play: false,
      });
      job.playing = !prior.music.preview;
      job.timerMinutes = prior.minutes;
      return runMusic(job, active);
    }
    const parsed = musicRequest(request);
    const command = parsed.text;
    const minutes = follow?.kind === 'replay' ? follow.minutes : parsed.minutes;
    // A failed new search must not leave an unrelated mix behind for “save these”.
    if (!follow && prior) forget();
    const result =
      follow?.kind === 'refine' && prior
        ? await refineMusic(prior.music, follow.change, pending.current.signal)
        : follow?.kind === 'replay' && prior
          ? { ...prior.music, preview: false }
          : await prepare(
              command,
              aiAvailable && !agentEnabled,
              userId!,
              pending.current.signal,
              agentEnabled,
              titles
            );
    if (!active()) return;
    return applyPlan(result, command, minutes, follow?.kind === 'replay');

    async function reviewSelectionName(music: Music, proposed?: string) {
      setPlan(music);
      if (!prior) throw new Error('Ask for a mix first.');
      const name =
        proposed ??
        (
          await askDetail(
            { kind: 'name', selection: prior },
            'What should I call this playlist?',
            active,
            !repeated && input !== 'typed'
          )
        )?.text;
      if (!name || !active()) return;
      if (!prior || recentSelection.read(String(userId)) !== prior)
        throw new Error('Ask for a mix first.');
      if (privateInput(name) || followUp('Save these as ' + name)?.kind !== 'save')
        throw new Error('Check the playlist name.');
      setPlan({ ...music, preview: true, filters: { ...music.filters, playlist: name } });
    }

    async function applyPlan(
      result: Plan,
      command: string,
      minutes: number | undefined,
      replay: boolean,
      quality = input
    ) {
      if (minutes && (result.kind !== 'music' || (!ownerMode && remoteDeviceOf(sessionState()))))
        throw new Error('Start music on this phone to use a sleep timer.');
      if (result.kind === 'draft') return presentDraft(result, request, quality, active);
      const playbackOnly =
        result.kind === 'music' &&
        !result.filters.playlist &&
        !result.destination &&
        !result.sleepMinutes &&
        !minutes;
      // History is evidence only for the current play request. Never reuse it
      // on a follow-up, a device transfer, or an action that writes data.
      const familiar =
        playbackOnly &&
        result === agent &&
        !result.preview &&
        result.songs.length === 1 &&
        !!result.familiarSongId &&
        result.familiarSongId === result.songs[0]?.id;
      const decision = decide(
        familiar && quality === 'weak' && typeof source === 'function' ? source(true) : quality,
        result.kind === 'music'
          ? {
              kind: 'music',
              autoplay: shouldPlay(command, result),
              playbackOnly,
            }
          : { kind: result.kind }
      );
      if (decision.mode === 'clarify') {
        setTyping(true);
        setError('Check what I heard before continuing.');
        return;
      }
      if (decision.mode === 'review' || decision.mode === 'ask') {
        if (result.kind === 'timer' || result.kind === 'control' || result.kind === 'now_playing')
          return;
        setPlan(result);
        if (result.kind === 'music') {
          rememberMusic(result, false, replay ? prior?.savedAs : undefined);
          if (minutes) setError('Review the selection first. Timer not set.');
        }
        return;
      }
      if (result.kind === 'timer') {
        const remote = remoteDeviceOf(sessionState());
        if (remote && !ownerMode) throw new Error('Sleep timers require playback on this phone.');
        if (remote && ownerMode) {
          await checkAccess();
          if (!active()) return;
          if (!(await remoteSleep(result.minutes, remote.deviceId)))
            throw new Error('Couldn’t confirm the remote timer.');
          if (!active()) return;
        } else {
          if (result.minutes) setSleepTimerMinutes(result.minutes);
          else clearSleepTimer();
          const timer = TrackPlayer.getSleepTimer();
          if (
            result.minutes
              ? timer?.type !== 'time' || Math.abs(timer.remainingSeconds - result.minutes * 60) > 2
              : timer?.type === 'time'
          )
            throw new Error('Couldn’t confirm the sleep timer. Check your player.');
        }
        const current = recentSelection.read(String(userId));
        if (current) current.minutes = result.minutes || undefined;
        succeeded(
          result.minutes
            ? 'Sleep timer set for ' + result.minutes + ' minutes'
            : 'Sleep timer canceled',
          'control'
        );
        return;
      }
      if (result.kind === 'control') {
        const songId = usePlayerStore.getState().currentSong?.id;
        setPhase('playback');
        const shared = sessionState().live;
        if (usePlayerStore.getState().activePlayerMode === 'group')
          throw new Error('Leave the music room to control personal playback.');
        const before = !shared ? bridgeNativeState() : undefined;
        const receipt = shared ? await sharedControl(result.action) : null;
        if (!active()) return;
        if (!shared) control(result.action);
        // Local skip handlers publish their chosen song synchronously before native playback.
        const targetId = shared ? receipt?.targetId : usePlayerStore.getState().currentSong?.id;
        const verified =
          songId &&
          (await observePlayback(
            {
              songId,
              action: result.action,
              targetId,
              playing: receipt?.playing,
              restart:
                receipt?.restart ?? (before?.songId === songId && (before?.positionSec ?? 0) >= 2),
            },
            playbackState,
            () => active() && (shared ? !!receipt?.current() : !sessionState().live)
          ));
        if (!active()) return;
        if (!verified) throw new Error('Couldn’t confirm the playback change.');
        succeeded(
          result.action === 'pause'
            ? 'Paused'
            : result.action === 'resume'
              ? 'Playing'
              : 'Playback updated',
          result.action === 'pause' || result.action === 'resume' ? 'control' : 'player'
        );
        return;
      }
      if (result.kind === 'now_playing') {
        const player = usePlayerStore.getState();
        const song =
          player.activePlayerMode === 'group'
            ? useGroupSessionStore.getState().currentItem?.song
            : player.currentSong;
        complete(
          song
            ? [song.name, song.artist_map?.primary_artists?.map((a) => a.name).join(', ')]
                .filter(Boolean)
                .join(' · ')
            : 'Nothing is playing yet.'
        );
        return;
      }
      if (result.kind !== 'music') return;
      const previousName = replay ? prior?.savedAs : undefined;
      rememberMusic(result, false, previousName);
      const name = result.filters.playlist;
      return runMusic(
        planSteps(result, {
          save: name ? { name, requestId: Crypto.randomUUID() } : undefined,
          play: true,
          minutes,
          savedAs: previousName,
        }),
        active,
        replay
      );
    }
  }
  function speak(fromHeader = false) {
    if (pending.current || !userId || !canRequest || !focused || AppState.currentState !== 'active')
      return;
    const entry = consumeVoiceRequest(userId);
    if (fromHeader && !entry) return;
    voiceRequest.current = true;
    const id = Crypto.randomUUID();
    turn.current = id;
    const tappedAt = entry?.tappedAt ?? Date.now();
    const timing = (stage: string, at = Date.now()) => {
      if (__DEV__ || process.env.EXPO_PUBLIC_ASSISTANT_TIMINGS === '1')
        console.info('[assistant] ' + JSON.stringify({ turn: id, stage, ms: at - tappedAt }));
    };
    const choosing =
      waiting?.question.kind === 'choice'
        ? waiting.question.choice
        : plan?.kind === 'playlist_choice'
          ? plan
          : undefined;
    void run(
      async (active) => {
        edit('');
        if (choosing) setPlan(choosing);
        setTyping(false);
        if (!entry?.attach && !voice?.canRecord?.()) {
          permissionPending.current = true;
          try {
            await microphone();
          } finally {
            permissionPending.current = false;
          }
        }
        if (!active() || AppState.currentState !== 'active') return;
        const session = entry?.session ?? startVoiceSession();
        recording.current = session;
        // Wait for onReadyForSpeech on updated native builds so opening words aren't clipped.
        if (!voice?.prepare) setPhase('listening');
        let sawPartial = false;
        let lastPartial = '';
        let capture;
        try {
          const listenNow = entry?.attach ?? listenForRequest.bind(null, session);
          capture = await captureRequest(
            listenNow,
            {
              onReady: (capturedAt?: number) => {
                timing('microphone ready', capturedAt);
                if (active())
                  setPhase((current) => (current === 'starting' ? 'listening' : current));
              },
              onEndOfSpeech: () => {
                timing('end of speech');
                if (active())
                  setPhase((current) => (current === 'listening' ? 'finishing' : current));
              },
              onPartial: (value) => {
                if (!active()) return;
                setPhase((current) => (current === 'starting' ? 'listening' : current));
                if (!sawPartial) {
                  timing('first partial');
                  if (ownerMode && !waiting && !choosing)
                    prepared.current = prepareContext(recentSelection.read(String(userId))?.music);
                }
                sawPartial = true;
                lastPartial = privateInput(value) ? '' : value;
                setText(lastPartial);
              },
            },
            () => manualFinish.current === session
          );
        } catch (error) {
          if (active() && lastPartial) setTyping(true);
          throw error;
        } finally {
          session.done();
        }
        timing('final result');
        if (!active() || AppState.currentState !== 'active') return;
        if (!capture) {
          if (lastPartial) setTyping(true);
          throw new Error(
            lastPartial
              ? 'Recording stopped. Check the text and tap send.'
              : 'No speech received. Tap to try again.'
          );
        }
        const { results, recovered } = capture;
        const transcript = results[0]!.text.trim();
        if (privateInput(transcript)) {
          edit('');
          throw new Error('Try a shorter request without private details.');
        }
        setText(transcript);
        if (recovered && (!agentEnabled || choosing || waiting)) {
          setTyping(true);
          throw new Error('Check the text and tap send to continue.');
        }
        const input = (familiarPlayback = false) =>
          assessSpeech(
            results,
            (a, b) => {
              if (choosing) {
                const index = playlistReply(a.text, choosing.matches);
                return index >= 0 && index === playlistReply(b.text, choosing.matches);
              }
              if (waiting) return false;
              if (sameTimedMusic(a.text, b.text)) return true;
              const dictation = compareDictation(a.text, b.text);
              if (dictation) return dictation;
              const primary = localCommand(a.text);
              if (primary?.kind === 'control') {
                return samePlaybackControl(a.text, b.text);
              }
              return (
                sameDeviceRequest(a.text, b.text, sessionState().devices) ??
                titleAlternatives([a, b]).length > 0
              );
            },
            lastPartial,
            ownerMode,
            familiarPlayback
          );
        await execute(
          transcript,
          recovered ? 'unscored' : input,
          active,
          titleAlternatives(results),
          choosing,
          false,
          recovered
        );
        if (active()) timing('request complete');
      },
      'starting',
      false
    );
  }
  const onVoiceEntry = useEffectEvent(speak);
  useEffect(() => {
    if (!focused || !foreground) return;
    // Defer consumption until after mount, including React's development effect replay.
    const frame = requestAnimationFrame(() => {
      if (!canRequest || !userId) return;
      if (pending.current) {
        discardVoiceRequest();
        return;
      }
      if (pendingVoiceRequest()) onVoiceEntry(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [canRequest, focused, foreground, userId]);

  const finishListening = useCallback(() => {
    const request = pending.current;
    if (!request || !recording.current?.current() || phase !== 'listening' || !voice?.stopListening)
      return;
    manualFinish.current = recording.current;
    setPhase('finishing');
    void voice.stopListening().catch(() => {
      if (pending.current === request) {
        cancel();
        setError('Couldn’t finish listening. Please try again.');
      }
    });
  }, [phase, cancel]);
  function submitText(input: string) {
    const value = input.trim();
    if (!value) return;
    void run(async (active) => {
      voiceRequest.current = false;
      turn.current = Crypto.randomUUID();
      edit(value);
      setTyping(false);
      try {
        await execute(value, 'typed', active);
      } catch (cause) {
        if (active()) setTyping(true);
        throw cause;
      }
    });
  }
  const busy = phase !== 'idle' && phase !== 'done';
  return {
    phase,
    receipt,
    steps,
    destination,
    sending,
    setSending,
    text,
    answer,
    error,
    plan,
    typing,
    edit,
    setTyping,
    run,
    rememberMusic,
    question: waiting?.prompt,
    cancelQuestion: () => {
      cancel();
      setTyping(false);
    },
    submit: () => submitText(text),
    submitText,
    confirmChange: (review: ChangeReview) =>
      void run(async (active) => {
        if (!pending.current || plan !== review) return;
        const message = await review.apply(pending.current.signal);
        if (active()) {
          setPlan(null);
          succeeded(message, 'library');
        }
      }),
    choosePlaylist: (choice: PlaylistChoice, id: number) =>
      void run((active) => {
        setWaiting(undefined);
        return playChoice(choice, id, active);
      }),
    finishListening: phase === 'listening' && voice?.stopListening ? finishListening : undefined,
    speak: () => speak(),
    cancel,
    complete,
    succeeded,
    success: success && phase === 'done' && !error && !typing,
    stay: () => setSuccess(false),
    busy,
    showReview:
      !!plan &&
      (!busy ||
        pendingReview === plan ||
        (plan.kind === 'playlist_choice' &&
          ['asking', 'starting', 'listening', 'finishing'].includes(phase))),
    visible: focused && foreground,
  };
}
