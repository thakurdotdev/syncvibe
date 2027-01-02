import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextExpiry, resolveAttempts, singleFlight } from './payment.logic';

const order = { razorpayOrderId: 'order_1', amount: 29900, currency: 'INR' };
const attempt = {
  id: 'pay_1',
  order_id: 'order_1',
  amount: '29900',
  currency: 'INR',
  status: 'failed',
  captured: false,
};
const paid = { ...attempt, id: 'pay_2', status: 'captured', captured: true };

test('a captured retry wins over earlier failed attempts in any order', () => {
  for (const attempts of [
    [attempt, paid],
    [paid, attempt],
  ])
    assert.deepEqual(resolveAttempts(order, attempts), { status: 'PAID', id: 'pay_2' });
});
test('empty, failed and unsettled orders have different recovery paths', () => {
  assert.equal(resolveAttempts(order, []).status, 'OPEN');
  assert.equal(resolveAttempts(order, [attempt]).status, 'FAILED');
  for (const status of ['created', 'authorized', 'captured'])
    assert.equal(resolveAttempts(order, [attempt, { ...attempt, status }]).status, 'PENDING');
});
test('mismatched gateway responses cannot activate a plan', () => {
  for (const fields of [
    { order_id: 'order_other' },
    { amount: '1' },
    { currency: 'USD' },
    { id: '' },
  ])
    assert.throws(() => resolveAttempts(order, [{ ...paid, ...fields }]));
});
test('a distinct capture preserves unused time, expired plans restart today', () => {
  const now = new Date('2026-05-12T00:00:00Z');
  assert.equal(nextExpiry(now, new Date('2026-08-12')).toISOString(), '2027-08-12T00:00:00.000Z');
  assert.equal(nextExpiry(now, new Date('2025-08-12')).toISOString(), '2027-05-12T00:00:00.000Z');
});
test('concurrent requests share work per user and failures release the lock', async () => {
  const run = singleFlight<number>();
  let count = 0;
  const start = async () => ++count;
  assert.deepEqual(await Promise.all([run(1, start), run(1, start), run(2, start)]), [1, 1, 2]);
  await assert.rejects(
    run(1, async () => {
      throw new Error('offline');
    })
  );
  assert.equal(await run(1, start), 3);
});
