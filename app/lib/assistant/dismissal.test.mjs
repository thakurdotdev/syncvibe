import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scheduleDismissal } from './dismissal.ts';

const settle = () => new Promise((resolve) => setImmediate(resolve));

it('leaves once after the short confirmation or the Android accessibility timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let closed = 0;
  for (const [message, extra, delay] of [
    ['Paused', 0, 1400],
    ['Saved', 5000, 5000],
    ['a'.repeat(100), 0, 3500],
  ]) {
    scheduleDismissal(
      message,
      async () => extra,
      () => true,
      () => closed++
    );
    await settle();
    t.mock.timers.tick(delay - 1);
    assert.equal(closed, 0);
    t.mock.timers.tick(10000);
    assert.equal(closed, 1);
    closed = 0;
  }
});

it('Keep open cancels before or after the accessibility response', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const ready of [false, true]) {
    const cancel = scheduleDismissal(
      'Playing',
      async (ms) => ms,
      () => true,
      () => assert.fail('closed')
    );
    if (ready) await settle();
    cancel();
    await settle();
    t.mock.timers.tick(10000);
  }
});

it('never pops a new screen if focus or foreground state changed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let visible = true;
  scheduleDismissal(
    'Playing',
    async () => {
      throw new Error();
    },
    () => visible,
    () => assert.fail('closed')
  );
  await settle();
  visible = false;
  t.mock.timers.tick(10000);
});
