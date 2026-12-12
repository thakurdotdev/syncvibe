import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState, Keyboard } from 'react-native';
import { useFocusEffect, useIsFocused } from 'expo-router';
import axios from 'axios';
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
} from './actions';
import { autoPlaylist, confirmation } from './commands';
import { consumeVoiceRequest, listen, microphone } from './speech';

type Phase =
  | 'idle'
  | 'starting'
  | 'listening'
  | 'thinking'
  | 'saving'
  | 'readback'
  | 'confirming'
  | 'sending'
  | 'done';
type Active = () => boolean;
type Task = (active: Active) => Promise<void>;

export function useAssistant(
  userId: number | string | undefined,
  allowed: boolean,
  aiAvailable: boolean
) {
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [phase, setPhase] = useState<Phase>('idle');
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [plan, setPlan] = useState<Music | Draft | null>(null);
  const [typing, setTyping] = useState(false);
  const token = useRef(0);
  const running = useRef(false);
  const permissionPending = useRef(false);

  const cancel = useCallback(() => {
    token.current++;
    running.current = false;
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
  async function run(task: Task) {
    if (running.current || !userId || !allowed || !focused) return;
    Keyboard.dismiss();
    running.current = true;
    const id = ++token.current;
    const active = () => id === token.current;
    setError('');
    setPhase('starting');
    try {
      await checkAccess();
      if (active()) await task(active);
    } catch (e) {
      if (active())
        setError(
          axios.isAxiosError(e)
            ? (e.response?.data?.message ?? 'Couldn’t connect. Try again.')
            : e instanceof Error
              ? e.message
              : 'Please try again.'
        );
    } finally {
      if (active()) {
        running.current = false;
        setPhase((current) => (current === 'done' ? 'done' : 'idle'));
      }
    }
  }

  async function confirmDraft(draft: Draft, request: string, active: Active) {
    const person = draft.people[0];
    if (!voice || !person || draft.people.length !== 1) return;
    const hindi = /[\u0900-\u097f]/.test(request);
    const locale = hindi ? 'hi-IN' : 'en-IN';
    const recipient = person.name + ' (@' + person.username + ')';
    const question = hindi
      ? recipient + ' को ' + (draft.song?.name ?? draft.body) + ' भेजें?'
      : (draft.song ? 'Share ' + draft.song.name : 'Send ' + draft.body) + ' to ' + recipient + '?';
    setPhase('readback');
    setAnswer(question);
    let reply;
    try {
      const spoken = await voice.speak(question, locale);
      if (!active() || !spoken) return;
      setPhase('confirming');
      reply = confirmation(await listen(locale, () => {}));
    } catch {
      if (active()) setError('Voice confirmation unavailable. Review the draft below.');
      return;
    }
    if (!active()) return;
    if (reply === 'cancel') {
      setPlan(null);
      complete('Canceled');
      return;
    }
    if (reply !== 'send') {
      setError('Nothing sent. Review the draft below.');
      return;
    }
    await checkAccess();
    if (!active()) return;
    setPhase('sending');
    await deliver(person, draft, active);
    if (active()) edit('');
  }

  async function execute(request: string, spoken: boolean, active: Active) {
    setPhase('thinking');
    const result = await prepare(request, aiAvailable, userId!);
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
    setPlan(result);
    if (result.kind === 'draft') {
      if (spoken) await confirmDraft(result, request, active);
      return;
    }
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
        if (active()) setText(value);
      });
      if (!active() || !transcript) return;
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

  function submit() {
    const value = text.trim();
    if (!value) return;
    void run(async (active) => {
      edit(value);
      setTyping(false);
      await execute(value, false, active);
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
    submit,
    speak,
    cancel,
    complete,
    busy: phase !== 'idle' && phase !== 'done',
    visible: focused && foreground,
  };
}
