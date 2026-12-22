import assert from 'node:assert/strict';
import { it } from 'node:test';
import { keyboardVisibility } from './keyboardVisibility.ts';

it('restores the deck after a lost hide event and keeps it hidden if typing resumes', async () => {
  const states = [];
  let ime = false;
  const state = keyboardVisibility(
    async () => ime,
    (visible) => states.push(visible)
  );
  state.event(true);
  await state.reconcile();
  ime = true;
  await state.reconcile();
  state.dispose();
  assert.deepEqual(states, [true, false, true]);
});

it('discards a late snapshot when the keyboard reopens or the route unmounts', async () => {
  const states = [];
  const state = keyboardVisibility(
    async () => false,
    (visible) => states.push(visible)
  );
  const pending = state.reconcile();
  state.event(true);
  await pending;
  const next = state.reconcile();
  state.dispose();
  await next;
  assert.deepEqual(states, [true]);
});

it('does not turn a missing Android window into a false hide', async () => {
  const states = [];
  const state = keyboardVisibility(
    async () => null,
    (visible) => states.push(visible)
  );
  state.event(true);
  await state.reconcile();
  state.dispose();
  assert.deepEqual(states, [true]);
});

it('recovers a missing hide on the same screen, then stops checking', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const states = [];
  let reads = 0;
  const state = keyboardVisibility(
    async () => ++reads === 1,
    (visible) => states.push(visible)
  );
  state.event(true);
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(1500);
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.deepEqual(states, [true, true, false]);
  assert.equal(reads, 2);
});

it('stops pending checks on background and reads the new window after resume', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const states = [];
  const state = keyboardVisibility(
    async () => false,
    (visible) => states.push(visible)
  );
  state.event(true);
  state.dispose();
  t.mock.timers.tick(3000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(states, [true]);
  state.afterTransition();
  t.mock.timers.tick(300);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(states, [true, false]);
});
