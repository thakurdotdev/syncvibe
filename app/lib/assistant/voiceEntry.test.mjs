import assert from 'node:assert/strict';
import { it } from 'node:test';
import { captureRequest, createVoiceSessions, startEntry } from './voiceEntry.ts';

it('starts on tap and replays the latest state when navigation finishes after speech', async () => {
  const events = [];
  const attach = startEntry(async (callbacks) => {
    events.push('start');
    callbacks.onReady(120);
    callbacks.onPartial('play');
    callbacks.onPartial('play a song');
    callbacks.onEndOfSpeech();
    return [{ text: 'play a song', confidence: 0.9 }];
  });
  assert.deepEqual(events, ['start']);
  const result = await attach({
    onReady: (time) => events.push(time),
    onPartial: (text) => events.push(text),
    onEndOfSpeech: () => events.push('end'),
  });
  assert.deepEqual(events, ['start', 120, 'play a song', 'end']);
  assert.deepEqual(result, [{ text: 'play a song', confidence: 0.9 }]);
  assert.throws(() => attach({ onPartial() {} }), /already in use/);
});

it('forwards live events after attachment and never substitutes partial text for cancellation', async () => {
  const recognition = Promise.withResolvers();
  let native;
  const attach = startEntry((callbacks) => {
    native = callbacks;
    return recognition.promise;
  });
  const events = [];
  const result = attach({ onReady: () => events.push('ready'), onPartial: (t) => events.push(t) });
  native.onReady();
  native.onPartial('send hello');
  recognition.resolve(null);
  assert.deepEqual(events, ['ready', 'send hello']);
  assert.equal(await result, null);
});

it('keeps early recognizer failures for the screen without an unhandled rejection', async () => {
  const attach = startEntry(async () => {
    throw new Error('Microphone busy');
  });
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(attach({ onPartial() {} }), /Microphone busy/);
});

function playback(volume = 0.8, playing = true) {
  const events = [];
  const player = {
    getVolume: () => volume,
    setVolume(value) {
      volume = value;
      events.push(value);
    },
  };
  const sessions = createVoiceSessions(
    player,
    () => playing,
    (id) => events.push(['cancel', id])
  );
  return { player, events, sessions };
}

it('ducks before recording starts and restores once even when navigation fails', () => {
  const { sessions, events } = playback();
  const first = sessions.start();
  startEntry(async () => {
    events.push('listening');
    return null;
  });
  first.cancel();
  first.done();
  first.cancel();
  assert.deepEqual(events, [0.15, 'listening', 0.8, ['cancel', first.id]]);
  assert.equal(sessions.busy(), false);
});

it('late cleanup from an older request cannot stop a newer recording or raise its volume', () => {
  const { sessions, player, events } = playback();
  const first = sessions.start();
  const second = sessions.start();
  first.cancel();
  first.done();
  assert.equal(first.current(), false);
  assert.equal(second.current(), true);
  assert.equal(player.getVolume(), 0.15);
  assert.deepEqual(events.filter(Array.isArray), [['cancel', first.id]]);
  second.done();
  assert.equal(player.getVolume(), 0.8);
});

it('preserves user volume changes, quiet playback and excluded players', () => {
  const { sessions, player } = playback();
  const recording = sessions.start();
  player.setVolume(0.4);
  recording.done();
  assert.equal(player.getVolume(), 0.4);
  for (const test of [playback(0.1), playback(1, false)]) {
    test.sessions.start().done();
    assert.deepEqual(test.events, []);
  }
});

it('recovers the displayed request only after speech ends and a final is missing', async () => {
  const callbacks = { onPartial() {} };
  for (const code of ['ERR_VOICE_NO_SPEECH', 'ERR_VOICE_TIMEOUT']) {
    const start = async (events) => {
      events.onPartial('play');
      events.onPartial('play what I listen mostly');
      events.onEndOfSpeech();
      throw Object.assign(new Error('failed'), { code });
    };
    const attach = startEntry(start);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(await captureRequest(attach, callbacks, () => false), {
      results: [{ text: 'play what I listen mostly' }],
      recovered: true,
    });
  }
  const finish = async (events) => {
    events.onPartial('play Achi Lagti Ho');
    return [];
  };
  assert.equal(await captureRequest(finish, callbacks, () => false), null);
  assert.equal((await captureRequest(finish, callbacks, () => true)).recovered, true);
});

it('prefers final results and never recovers cancellation, a live partial or a mic error', async () => {
  const capture = (result, ended = true) =>
    captureRequest(
      async (events) => {
        events.onPartial('play a song');
        if (ended) events.onEndOfSpeech();
        if (result instanceof Error) throw result;
        return result;
      },
      { onPartial() {} },
      () => false
    );
  const results = [{ text: 'play another song', confidence: 0.3 }];
  assert.deepEqual(await capture(results), { results, recovered: false });
  assert.equal(await capture(null), null);
  await assert.rejects(
    capture(Object.assign(new Error('timeout'), { code: 'ERR_VOICE_TIMEOUT' }), false),
    /timeout/
  );
  await assert.rejects(
    capture(Object.assign(new Error('audio'), { code: 'ERR_VOICE_SOURCE' })),
    /audio/
  );
});
