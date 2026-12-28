import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

// Run the actual orchestration with a synthetic recognizer and planner, without loading Android.
const require = createRequire(import.meta.url);
const { outputText } = ts.transpileModule(
  readFileSync(new URL('./useAssistant.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }
);
const load = new Function('require', 'exports', '__DEV__', outputText);
const state = {
  getState: () => ({ activePlayerMode: 'normal', currentSong: { id: '1' } }),
  subscribe: () => () => {},
};
async function clarify(confidence, missingFinal = false, control = false) {
  let acknowledgements = 0;
  let listens = 0,
    plans = 0,
    plays = 0;
  const errors = [];
  const services = {
    react: {
      useState: (value) => [
        value,
        (update) => {
          if (
            typeof update === 'string' &&
            (update.startsWith('The assistant is') ||
              update.startsWith('Unexpected') ||
              update.includes('Couldn’t confirm playback'))
          )
            errors.push(update);
        },
      ],
      useRef: (current) => ({ current }),
      useEffect() {},
      useCallback: (f) => f,
      useEffectEvent: (f) => f,
    },
    'expo-router': { useIsFocused: () => true, useFocusEffect() {} },
    'expo-crypto': { randomUUID: () => crypto.randomUUID() },
    'react-native': { Keyboard: { dismiss() {} }, AppState: { currentState: 'active' } },
    '@/context/SocketContext': { useChat: () => ({ socket: null }) },
    '@/modules/assistant-voice': { voice: { canRecord: () => true } },
    './speech': {
      consumeVoiceRequest() {},
      startVoiceSession: () => ({ done() {} }),
      readBack: async () => true,
      listenForRequest: async (_, events) => {
        if (missingFinal) {
          events.onPartial(missingFinal.text);
          events.onEndOfSpeech();
          if (missingFinal.final) return [{ text: missingFinal.text, confidence }];
          if (missingFinal.error)
            throw Object.assign(new Error('Recognition failed'), { code: missingFinal.error });
          return [];
        }
        if (control) return [{ text: 'Pause the music', confidence }];
        return ++listens === 1
          ? [{ text: 'Play something', confidence: 0.98 }]
          : [{ text: 'Here', confidence }];
      },
    },
    './actions': {
      control: (action) => {
        assert.equal(action, 'pause');
        plays++;
      },
      prepareAgent: async () => {
        plans++;
        if (missingFinal?.busy)
          throw { response: { status: 503, headers: { 'retry-after': missingFinal.busy } } };
        return plans === 1 && !missingFinal
          ? { kind: 'clarify', topic: 'music', play: true }
          : (missingFinal?.plan ?? {
              kind: 'music',
              filters: { artists: [], limit: 1 },
              songs: [{ id: '1', name: 'Here' }],
              preview: false,
            });
      },
      playSelection: async () => {
        plays++;
      },
    },
    '@/stores/playerStore': { usePlayerStore: state },
    '@/stores/playerSessionStore': {
      usePlayerSessionStore: state,
      sessionState: () => ({ live: control === 'connected' }),
      remoteDeviceOf: () => (missingFinal?.offlineRemote ? { deviceId: 'browser' } : null),
    },
    '@/stores/trackPlayerBridge': {
      bridgeNativeState: () => ({ songId: '1', playing: !control && plays > 0 }),
    },
    '@/lib/player': {
      sharedControl: async (action) => {
        assert.equal(action, 'pause');
        acknowledgements++;
        return { current: () => true };
      },
    },
    './playback': require('./playback.ts'),
    axios: {
      __esModule: true,
      default: {
        isAxiosError: (error) => {
          if (error.response) return true;
          errors.push(error.message);
          return false;
        },
      },
    },
  };
  const exports = {};
  load(
    (name) =>
      services[name] ??
      (['./voiceEntry', './commands', './sequence', './conversation', './decision'].includes(name)
        ? require(name + '.ts')
        : {}),
    exports,
    false
  );
  exports
    .useAssistant(1, { allowed: true, ready: true }, true, true, false, async () => true)
    .speak();
  await new Promise((resolve) => setImmediate(resolve));
  require('./conversation.ts').recentSelection.clear();
  assert.deepEqual(
    errors,
    missingFinal?.expectedError
      ? [missingFinal.expectedError]
      : missingFinal?.review
        ? ['Check the text and tap send to continue.']
        : []
  );
  assert.equal(plans, missingFinal ? 1 : control ? 0 : 2);
  assert.equal(acknowledgements, control === 'connected' ? 1 : 0);
  return plays;
}
it('uses the spoken answer’s own evidence when the first turn is confident', async () => {
  assert.equal(await clarify(0.12), 0);
  assert.equal(await clarify(0.95), 1);
});

it('plays a recovered song request when Android ends without a final transcript', async () => {
  for (const error of [undefined, 'ERR_VOICE_NO_SPEECH', 'ERR_VOICE_TIMEOUT']) {
    assert.equal(await clarify(0.98, { text: 'play Dilruba', error }), 1);
  }
});

it('confirms native playback when the former remote is offline', async () => {
  assert.equal(await clarify(0.98, { text: 'play Tum Hi Ho', offlineRemote: true }), 1);
});

it('keeps recovered controls, sends and timers out of execution', async () => {
  for (const [text, plan] of [
    ['pause the music', { kind: 'control', action: 'pause' }],
    ['send a message', { kind: 'message' }],
    ['play Dilruba for ten minutes', { kind: 'music', filters: {}, sleepMinutes: 10 }],
  ])
    assert.equal(await clarify(0.98, { text, plan, review: true }), 0);
});

it('executes a recognized local control without calling the planner', async () => {
  assert.equal(await clarify(0.98, false, true), 1);
});

it('uses the connected player acknowledgment without a planner or duplicate local control', async () => {
  assert.equal(await clarify(0.98, false, 'connected'), 0);
});

it('plays a familiar low-confidence request without turning a preview or other song into autoplay', async () => {
  const plan = {
    kind: 'music',
    filters: { title: 'Tum Hi Ho', artists: [], limit: 1 },
    songs: [{ id: '1', name: 'Tum Hi Ho' }],
    preview: false,
  };
  const request = (extra) =>
    clarify(0.41, { text: 'play Tum Hi Ho', final: true, plan: { ...plan, ...extra } });
  assert.equal(await request({ familiarSongId: '1' }), 1);
  assert.equal(await request({ familiarSongId: '2' }), 0);
  assert.equal(await request({ familiarSongId: '1', preview: true }), 0);
  assert.equal(await request({}), 0);
});

it('shows only a validated retry interval and never repeats the command on a busy response', async () => {
  for (const [busy, expectedError] of [
    ['7', 'The assistant is busy. Try again in 7 seconds.'],
    ['1', 'The assistant is busy. Try again in 1 second.'],
    ['private response', 'The assistant is temporarily unavailable. Try again shortly.'],
  ])
    assert.equal(
      await clarify(0.98, { text: 'play Dilruba', final: true, busy, expectedError }),
      0
    );
});
