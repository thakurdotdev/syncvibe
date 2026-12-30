import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scheduleVoiceFeedback } from './voiceFeedback.ts';

it('shows feedback only while the request is pending', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stages = [];
  const begin = () => scheduleVoiceFeedback((stage) => stages.push(stage));
  const fast = begin();
  t.mock.timers.tick(249);
  fast();
  t.mock.timers.tick(4000);
  assert.deepEqual(stages, []);
  const medium = begin();
  t.mock.timers.tick(250);
  medium();
  t.mock.timers.tick(4000);
  assert.deepEqual(stages, ['dots']);
  const slow = begin();
  t.mock.timers.tick(3199);
  assert.deepEqual(stages, ['dots', 'dots']);
  t.mock.timers.tick(1);
  assert.deepEqual(stages, ['dots', 'dots', 'hint']);
  slow();
});
