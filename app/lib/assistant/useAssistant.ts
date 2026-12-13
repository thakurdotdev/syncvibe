import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState, Keyboard } from 'react-native';
import { useFocusEffect, useIsFocused } from 'expo-router';
import axios from 'axios';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { usePlayerStore } from '@/stores/playerStore';
import { voice } from '@/modules/assistant-voice';
import { clearSleepTimer, setSleepTimerMinutes } from '@/stores/sleepTimerStore';
import {
  checkAccess,
  control,
  deliver,
  play,
  prepare,
  save,
  type Draft,
  type Music,
  type RoomReview,
} from './actions';
import { autoPlaylist, privateInput } from './commands';
import { reviewDraft } from './recipients';
import { consumeVoiceRequest, listen, microphone } from './speech';

// A backend or proxy error can contain the original input. Only display fixed messages.
function requestError(status?: number) {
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
  | 'saving'
  | 'choices'
  | 'choosing'
  | 'readback'
  | 'confirming'
  | 'sending'
  | 'done';
type Active = () => boolean;
type Task = (active: Active) => Promise<void>;

export function useAssistant(
  userId: number | string | undefined,
  allowed: boolean,
  aiAvailable: boolean,
  agentEnabled: boolean,
  verify: () => Promise<boolean>
) {
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [phase, setPhase] = useState<Phase>('idle');
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [plan, setPlan] = useState<Music | Draft | RoomReview | null>(null);
  const [typing, setTyping] = useState(false);
  const pending = useRef<AbortController | null>(null);

  const permissionPending = useRef(false);

  const cancel = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    setText('');
    setPlan(null);
    setAnswer('');
    setError('');
    void voice?.cancel().catch(() => {});
    setPhase('idle');
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (!userId || !allowed) return;
      return cancel;
    }, [cancel, userId, allowed])
  );
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active');
      if (state === 'background' && !permissionPending.current) cancel();
    });
    return () => subscription.remove();
  }, [cancel]);

  function edit(value: string) {
    setText(value);
    setPlan(null);
    setError('');
    setAnswer('');
  }
  function complete(message: string) {
    setAnswer(message);
    setPhase('done');
  }
  async function run(
    task: Task,
    progress: 'starting' | 'saving' | 'sending' | 'playback' = 'starting'
  ) {
    if (pending.current || !userId || !allowed || !focused || AppState.currentState !== 'active')
      return;
    Keyboard.dismiss();
    const controller = new AbortController();
    pending.current = controller;
    const active = () => pending.current === controller;
    setError('');
    if (progress !== 'playback') setPhase(progress);
    try {
      if (!(await verify())) throw new Error('Assistant access unavailable.');
      if (active()) await task(active);
    } catch (e) {
      if (active())
        setError(
          axios.isAxiosError(e)
            ? requestError(e.response?.status)
            : e instanceof Error
              ? e.message
              : 'Please try again.'
        );
    } finally {
      if (active()) {
        pending.current = null;
        setPhase((current) => (current === 'done' ? 'done' : 'idle'));
      }
    }
  }

  async function confirmDraft(draft: Draft, request: string, active: Active) {
    const speaker = voice;
    if (!speaker) return;
    const hindi = /[\u0900-\u097f]/.test(request);
    const locale = hindi ? 'hi-IN' : 'en-IN';
    let result;
    try {
      result = await reviewDraft(draft, hindi, async (question, step) => {
        if (!active()) return null;
        setPhase(step === 'choose' ? 'choices' : 'readback');
        setAnswer(
          step === 'confirm' ? question + '\n' + (draft.song?.name ?? draft.body) : question
        );
        const spoken = await speaker.speak(question, locale);
        if (!active() || !spoken) return null;
        setPhase(step === 'choose' ? 'choosing' : 'confirming');
        return listen(locale, () => {});
      });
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
    setPhase('sending');
    await deliver(result.person, draft, active);
    if (active()) edit('');
  }

  async function execute(request: string, spoken: boolean, active: Active) {
    setPhase('thinking');
    if (!pending.current) return;
    const result = await prepare(
      request,
      aiAvailable,
      userId!,
      pending.current.signal,
      agentEnabled
    );
    if (!active()) return;
    if (result.kind === 'timer') {
      if (result.minutes) setSleepTimerMinutes(result.minutes);
      else clearSleepTimer();
      complete(
        result.minutes
          ? 'Sleep timer set for ' + result.minutes + ' minutes'
          : 'Sleep timer canceled'
      );
      return;
    }
    if (result.kind === 'control') {
      control(result.action);
      complete('Playback updated');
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
    setPlan(result);
    if (result.kind === 'draft') {
      if (spoken) await confirmDraft(result, request, active);
      return;
    }
    if (result.kind !== 'music' || result.preview) return;
    const name = result.filters.playlist;
    if (name) {
      if (!autoPlaylist(request)) return;
      setPhase('saving');
      await checkAccess();
      if (!active()) return;
      await save(name, result.songs);
      if (!active()) return;
      setPlan({ ...result, filters: { ...result.filters, playlist: undefined } });
    }
    play(result.songs);
    complete(name ? 'Saved ' + name + '. Playing it now.' : 'Playing ' + result.songs[0]!.name);
  }

  function speak() {
    void run(async (active) => {
      edit('');
      setTyping(false);
      permissionPending.current = true;
      try {
        await microphone();
      } finally {
        permissionPending.current = false;
      }
      if (!active() || AppState.currentState !== 'active') return;
      setPhase('listening');
      const transcript = await listen('auto', (value) => {
        if (active()) setText(privateInput(value) ? '' : value);
      });
      if (!active() || !transcript) return;
      if (privateInput(transcript)) {
        edit('');
        throw new Error('Try a shorter request without private details.');
      }
      setText(transcript);
      await execute(transcript, true, active);
    });
  }
  const onVoiceEntry = useEffectEvent(speak);
  useEffect(() => {
    if (!allowed || !focused || !foreground || !userId) return;
    // Wait for the screen to mount before consuming the single use Search button tap.
    const frame = requestAnimationFrame(() => {
      if (consumeVoiceRequest()) onVoiceEntry();
    });
    return () => cancelAnimationFrame(frame);
  }, [allowed, focused, foreground, userId]);

  function finishListening() {
    const request = pending.current;
    if (!request || phase !== 'listening' || !voice?.stopListening) return;
    setPhase('finishing');
    void voice.stopListening().catch(() => {
      if (pending.current === request) {
        cancel();
        setError('Couldn’t finish listening. Please try again.');
      }
    });
  }
  function submitText(input: string) {
    const value = input.trim();
    if (!value) return;
    void run(async (active) => {
      edit(value);
      setTyping(false);
      try {
        await execute(value, false, active);
      } catch (cause) {
        if (active()) setTyping(true);
        throw cause;
      }
    });
  }
  return {
    phase,
    text,
    answer,
    error,
    plan,
    typing,
    edit,
    setTyping,
    run,
    submit: () => submitText(text),
    submitText,
    finishListening: phase === 'listening' && voice?.stopListening ? finishListening : undefined,
    speak,
    cancel,
    complete,
    busy: phase !== 'idle' && phase !== 'done',
    visible: focused && foreground,
  };
}
