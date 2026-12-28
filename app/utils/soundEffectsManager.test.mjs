import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const { outputText } = ts.transpileModule(
  readFileSync(new URL('./soundEffectsManager.ts', import.meta.url), 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }
);

const flush = () => new Promise((resolve) => setImmediate(resolve));
function fixture() {
  const music = {
    volume: 0.8,
    getVolume() {
      return this.volume;
    },
    setVolume(n) {
      this.volume = n;
    },
  };
  const clips = [];
  const listeners = new Set();
  const native = {
    'react-native': {
      AppState: {
        addEventListener(_, f) {
          listeners.add(f);
          return { remove: () => listeners.delete(f) };
        },
      },
    },
    '@react-native-async-storage/async-storage': {
      __esModule: true,
      default: { getItem: async () => null },
    },
    '@rntp/player': { __esModule: true, default: music },
    'expo-audio': {
      setAudioModeAsync: async () => {},
      createAudioPlayer() {
        const clip = {
          addListener(_, update) {
            this.update = update;
          },
          seekTo: async (seconds) => {
            clip.position = seconds;
          },
          play() {
            this.update({
              playing: true,
              isLoaded: true,
              currentTime: this.position || 0,
              duration: 4,
            });
          },
          pause() {},
          remove() {
            this.removed = true;
          },
        };
        clips.push(clip);
        return clip;
      },
    },
  };
  const out = {};
  new Function('require', 'exports', outputText)((name) => native[name], out);
  return { music, listeners, clips, manager: out.soundEffectsManager };
}
it('plays only the last preview, even if the same sound was tapped twice during setup', async () => {
  const { manager, music, clips, listeners } = fixture();
  const stale = manager.playPreview('sound');
  manager.playPreview('sound');
  await flush();
  stale();
  assert.equal(clips.length, 1);
  assert.equal(music.volume, 0.2);
  manager.playPreview('next', undefined, undefined, undefined, 2);
  await flush();
  assert.ok(clips[0].removed);
  assert.equal(clips[1].position, 2);
  clips[0].update({ didJustFinish: true });
  assert.equal(music.volume, 0.2);
  clips[1].update({ didJustFinish: true });
  assert.equal(music.volume, 0.8);
  assert.equal(listeners.size, 0);
});
it('restores after errors and backgrounding and respects manual volume changes', async () => {
  const { manager, music, clips, listeners } = fixture();
  manager.playPreview('test');
  await flush();
  clips[0].update({ playbackState: 'error' });
  assert.equal(music.volume, 0.8);
  manager.playPreview('test');
  await flush();
  for (const listener of listeners) listener('background');
  assert.equal(music.volume, 0.8);
  assert.equal(listeners.size, 0);
  manager.playPreview('test');
  await flush();
  music.volume = 0.6;
  manager.stopPreview();
  assert.equal(music.volume, 0.6);
});
