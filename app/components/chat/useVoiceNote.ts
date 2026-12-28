import { toast } from '@/context/ToastContext';
import { VOICE_MESSAGE_NAME } from '@/lib/attachments';
import type { PickedFile } from '@/lib/chat';
import { usePlayerStore } from '@/stores/playerStore';
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

/** A voice: one channel at a speech bit rate keeps a minute well under a megabyte. */
const VOICE_OPTIONS: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 44100,
  numberOfChannels: 1,
  bitRate: 64000,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.HIGH },
  web: { mimeType: 'audio/webm', bitsPerSecond: 64000 },
};

export const VOICE_MAX_MS = 10 * 60 * 1000;
const VOICE_MIN_MS = 1000;

const discard = (uri: string | null) => {
  if (!uri) return;
  try {
    new File(uri).delete();
  } catch {
    // Already gone: the system clears the cache folder too.
  }
};

/**
 * Records a voice message with pause/resume and optional listen-back preview before sending.
 * Music you're playing pauses while you record.
 */
export const useVoiceNote = (onRecorded: (file: PickedFile) => void) => {
  const recorder = useAudioRecorder(VOICE_OPTIONS);
  const state = useAudioRecorderState(recorder, 200);
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [preview, setPreview] = useState<PickedFile | null>(null);
  const busy = useRef(false);
  const previewRef = useRef<PickedFile | null>(null);
  const lastDurationRef = useRef(0);

  useEffect(() => {
    if (recording && state.durationMillis > lastDurationRef.current) {
      lastDurationRef.current = state.durationMillis;
    }
  }, [recording, state.durationMillis]);

  const setPreviewState = useCallback((next: PickedFile | null) => {
    previewRef.current = next;
    setPreview(next);
  }, []);

  const start = useCallback(async () => {
    if (busy.current || recording) return;
    if (previewRef.current) {
      discard(previewRef.current.uri);
      setPreviewState(null);
    }
    busy.current = true;
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        toast('Allow SyncVibe to use the microphone in your phone settings', { type: 'error' });
        return;
      }
      const player = usePlayerStore.getState();
      if (player.isPlaying && player.activePlayerMode === 'normal') player.handlePlayPause();
      await setAudioModeAsync({ allowsRecording: true });
      await recorder.prepareToRecordAsync();
      lastDurationRef.current = 0;
      recorder.record();
      setPaused(false);
      setRecording(true);
    } catch (error) {
      console.error('Starting a voice message failed:', error);
      toast("Couldn't start recording. Try again.", { type: 'error' });
    } finally {
      busy.current = false;
    }
  }, [recorder, recording, setPreviewState]);

  const togglePause = useCallback(() => {
    if (busy.current || !recording) return;
    try {
      if (paused) {
        recorder.record();
        setPaused(false);
      } else {
        recorder.pause();
        setPaused(true);
      }
    } catch (error) {
      console.error('Pausing a voice message failed:', error);
    }
  }, [recorder, recording, paused]);

  const finish = useCallback(
    async (mode: 'send' | 'preview' | 'cancel', fromBackground = false) => {
      if (busy.current || !recording) return;
      busy.current = true;
      let durationMs = 0;
      try {
        durationMs = Math.max(recorder.getStatus().durationMillis, lastDurationRef.current);
        await recorder.stop();
      } catch (error) {
        console.error('Stopping a voice message failed:', error);
      }
      setRecording(false);
      setPaused(false);
      busy.current = false;
      setAudioModeAsync({ allowsRecording: false }).catch(() => {});

      const uri = recorder.uri;
      if (mode === 'cancel' || !uri) {
        discard(uri);
        return;
      }
      if (durationMs < VOICE_MIN_MS) {
        discard(uri);
        toast('Too short to send. Record a little longer.');
        return;
      }
      let size = 0;
      try {
        size = new File(uri).size ?? 0;
      } catch {
        // Measured again by the upload; a size of 0 only hides it in the bubble meanwhile.
      }
      const file: PickedFile = {
        key: uri,
        uri,
        name: VOICE_MESSAGE_NAME,
        size,
        kind: 'audio',
        durationSec: Math.max(1, Math.round(durationMs / 1000)),
      };
      if (mode === 'preview') {
        setPreviewState(file);
        if (fromBackground) toast('Recording saved — tap play to listen before sending');
        return;
      }
      onRecorded(file);
    },
    [recorder, recording, onRecorded, setPreviewState]
  );

  const sendPreview = useCallback(() => {
    const file = previewRef.current;
    if (!file) return;
    setPreviewState(null);
    onRecorded(file);
  }, [onRecorded, setPreviewState]);

  const discardPreview = useCallback(() => {
    const file = previewRef.current;
    if (!file) return;
    setPreviewState(null);
    discard(file.uri);
  }, [setPreviewState]);

  // The longest a voice message goes: it's sent when it gets there.
  useEffect(() => {
    if (recording && state.durationMillis >= VOICE_MAX_MS) void finish('send');
  }, [recording, state.durationMillis, finish]);

  // Leaving to the background stops an active recording into preview if long enough, so nothing
  // said isn't silently lost.
  useEffect(() => {
    if (!recording) return undefined;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        void finish('preview', true);
      }
    });
    return () => subscription.remove();
  }, [recording, finish]);

  // Leaving the chat mid-recording or with an unsent preview throws it away.
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  }, [finish]);
  useEffect(
    () => () => {
      void finishRef.current('cancel');
      if (previewRef.current) discard(previewRef.current.uri);
    },
    []
  );

  return {
    recording,
    paused,
    preview,
    durationMs: recording ? state.durationMillis : 0,
    start,
    togglePause,
    stopForPreview: () => finish('preview'),
    send: () => finish('send'),
    cancel: () => finish('cancel'),
    sendPreview,
    discardPreview,
  };
};
