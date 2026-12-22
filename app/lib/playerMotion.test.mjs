import assert from 'node:assert/strict';
import { it } from 'node:test';
import { CLOSED_PLAYER, movePlayer, playerBackTarget, settledPlayer } from './playerMotion.ts';

const song = movePlayer(CLOSED_PLAYER, 'player');
const queue = movePlayer(song, 'queue');
const back = (state) => movePlayer(state, playerBackTarget(state.target));
const resume = (state) => settledPlayer(state, state.revision);

it('resumes an interrupted open or uncommitted swipe on the song at full opacity', () => {
  const restored = resume(song);
  assert.equal(restored.progress, 1);
  assert.equal(restored.queueShown, 0);
  assert.equal(restored.motion.tab, 'player');
  assert.notEqual(restored.motion.revision, song.revision);
});

it('resumes a committed queue, then Back returns to the song before closing', () => {
  const restored = resume(queue);
  assert.equal(restored.progress, 1);
  assert.equal(restored.queueShown, 1);
  assert.equal(restored.motion.tab, 'queue');
  const returning = back(restored.motion);
  assert.equal(resume(returning).queueShown, 0);
  assert.equal(returning.tab, 'player');
  assert.equal(back(returning).target, 'closing');
});

it('finishes an interrupted dismissal without losing the outgoing tab mid-animation', () => {
  const closing = movePlayer(queue, 'closing');
  assert.equal(closing.tab, 'queue');
  const restored = resume(closing);
  assert.equal(restored.motion.target, 'closed');
  assert.equal(restored.motion.tab, 'player');
  assert.equal(restored.progress, 0);
  assert.equal(restored.queueShown, 0);
  assert.equal(playerBackTarget('closed'), 'closed');
});

it('ignores stale close callbacks and queue guards after reopening or resuming', () => {
  const closing = back(song);
  const reopened = movePlayer(closing, 'player');
  assert.equal(settledPlayer(reopened, closing.revision), null);
  assert.equal(settledPlayer(back(queue), queue.revision), null);
  assert.equal(settledPlayer(resume(queue).motion, queue.revision), null);
});
