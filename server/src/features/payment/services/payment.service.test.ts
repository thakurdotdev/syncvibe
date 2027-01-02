import { test } from 'node:test';
import assert from 'node:assert/strict';

// Exercise the real services with isolated model and gateway doubles, never a live account.
process.env.DATABASE_URL = 'postgres://localhost:1/payment_test';
process.env.RAZORPAY_TEST_API_KEY = 'rzp_test_mock';
process.env.RAZORPAY_TEST_API_SECRET = 'test-only';

test('two devices, lost webhook, replay and a second distinct capture', async (t) => {
  const { Payment, User, Plan, UserEntitlement } = await import('@/models/index');
  const { default: db } = await import('@/utils/sequelize');
  const { razorpay } = await import('./razorpay.service');
  const { reserveOrder, reconcile, settleCapture, markPaymentFailed } =
    await import('./payment.service');
  const { Billing } = await import('@/models/payment/billing.model');
  t.mock.method(Billing, 'findByPk', () => ({ mode: 'test', enabled: true, amount: 29900 }));
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  t.mock.method(db, 'transaction', (run: (transaction: typeof tx) => unknown) => run(tx));
  t.mock.method(User, 'findOne', () => ({ userid: 17 }));
  t.mock.method(Plan, 'findOne', () => ({ planid: 1 }));
  const payments: Array<{
    paymentid: number;
    razorpayOrderId: string;
    status: string;
    save: () => void;
  }> = [];
  let access: { paymentid: number; expiresAt: Date; save: () => void } | undefined;
  t.mock.method(UserEntitlement, 'findOne', () => access ?? null);
  t.mock.method(UserEntitlement, 'create', (row: NonNullable<typeof access>) => {
    access = { ...row, save: () => {} };
    return access;
  });
  t.mock.method(Payment, 'findOne', ({ where }: { where: { razorpayOrderId?: string } }) =>
    where.razorpayOrderId
      ? payments.find((p) => p.razorpayOrderId === where.razorpayOrderId)
      : payments.at(-1)
  );
  t.mock.method(Payment, 'create', (row: (typeof payments)[number]) => {
    const payment = { ...row, paymentid: payments.length + 1, save: () => {} };
    payments.push(payment);
    return payment;
  });
  const create = t.mock.method(razorpay.orders, 'create', () => ({ id: 'order_1' }));
  t.mock.method(razorpay.orders, 'fetchPayments', () => ({
    items: [
      {
        id: 'pay_1',
        order_id: 'order_1',
        amount: 29900,
        currency: 'INR',
        captured: true,
        status: 'captured',
      },
    ],
  }));
  const [one, two] = await Promise.all([reserveOrder(17), reserveOrder(17)]);
  assert.ok(one && two);
  assert.equal(create.mock.callCount(), 1);
  assert.equal(one.payment.paymentid, two.payment.paymentid);
  await markPaymentFailed('order_1');
  assert.equal((await reserveOrder(17))?.resumed, true);
  assert.equal(await reconcile(one.payment), 'PAID');
  assert.equal(await reserveOrder(17), null);
  const firstExpiry = access?.expiresAt.getTime();
  assert.ok(firstExpiry);
  assert.equal((await settleCapture('order_1', 'pay_1', 29900, 'INR', 'test')).updated, false);
  assert.equal(access?.expiresAt.getTime(), firstExpiry);
  assert.equal((await markPaymentFailed('order_1')).updated, false);
  payments.push({ ...payments[0]!, paymentid: 2, razorpayOrderId: 'order_2', status: 'CREATED' });
  await settleCapture('order_2', 'pay_2', 29900, 'INR', 'test');
  assert.ok(access && access.expiresAt.getTime() > firstExpiry);
  assert.equal(access.paymentid, 2);
  access.expiresAt = new Date(0);
  payments.push({ ...payments[0]!, paymentid: 3, razorpayOrderId: 'order_3', status: 'CREATED' });
  await settleCapture('order_3', 'pay_3', 29900, 'INR', 'test');
  assert.ok(access.expiresAt.getTime() > Date.now());
  assert.equal(access.paymentid, 3);
});
