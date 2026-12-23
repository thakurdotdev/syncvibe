import assert from 'node:assert/strict';
import { it } from 'node:test';
import { bugContext } from './bugContext.ts';

it('only includes fixed labels, bounded to the last six events and five minutes', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  bugContext.clear();
  bugContext.screen('home');
  bugContext.screen('message/123');
  bugContext.screen('constructor');
  bugContext.screen('profile');
  assert.equal(bugContext.snapshot(), 'Home');
  bugContext.event('Player');
  bugContext.event('Queue');
  bugContext.event('Queue');
  bugContext.event('Background');
  t.mock.timers.tick(1000);
  bugContext.event('Resumed');
  bugContext.screen('search');
  bugContext.screen('artist');
  assert.equal(bugContext.snapshot(), 'Player → Queue → Background → Resumed → Search → Artist');
  t.mock.timers.tick(299000);
  assert.equal(bugContext.snapshot(), 'Resumed → Search → Artist');
  bugContext.clear();
  assert.equal(bugContext.snapshot(), '');
});
