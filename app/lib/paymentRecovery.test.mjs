import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkoutMarker, recoveryState } from './paymentRecovery.ts';

test('restore interrupted checkouts and migrate old submitted markers', () => {
  assert.deepEqual(checkoutMarker('100:7'), { paymentId: 7, started: 100 });
  assert.deepEqual(checkoutMarker('submitted:7'), { paymentId: 7, started: 0 });
  for (const bad of [null, '', '100:0', '100:abc', '100:1.5'])
    assert.equal(checkoutMarker(bad), null);
});
test('empty order allows a retry after the bank handoff window', () => {
  assert.equal(recoveryState('OPEN', 100, 200), 'PENDING');
  assert.equal(recoveryState('OPEN', 100, 30100), 'OPEN');
});
test('confirmed, failed and pending attempts always follow server status', () => {
  for (const state of ['PAID', 'FAILED', 'PENDING'])
    assert.equal(recoveryState(state, 100, 99999999), state);
});
