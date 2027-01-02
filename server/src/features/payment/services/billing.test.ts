import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { seal, open } from './credentials';

process.env.DATABASE_URL = 'postgres://localhost:1/billing_test';
process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex');
process.env.RAZORPAY_TEST_API_KEY = 'rzp_test_mock';
process.env.RAZORPAY_TEST_API_SECRET = 'test-only';
process.env.RAZORPAY_WEBHOOK_SECRET = 'webhook-test-only';

test('live credentials are encrypted and test callbacks stay in their own mode', async () => {
  const { Billing, visibleStatuses } = await import('@/models/payment/billing.model');
  const { gateway, webhookMode, validateLive } = await import('./razorpay.service');
  const settings = Billing.build({ mode: 'test' });
  assert.throws(() => gateway(settings, 'live'));
  const live = {
    key: 'rzp_live_example',
    secret: 'mock-key-secret',
    webhook: 'different-live-webhook',
  };
  await assert.rejects(validateLive({ ...live, key: 'rzp_test_mock' }));
  await assert.rejects(validateLive({ ...live, webhook: process.env.RAZORPAY_WEBHOOK_SECRET! }));
  const ciphertext = seal(live);
  assert.ok(!ciphertext.includes(live.secret));
  assert.notEqual(ciphertext, seal(live));
  assert.deepEqual(open(ciphertext), live);
  const corrupt = Buffer.from(ciphertext, 'base64');
  corrupt[15] = corrupt[15]! ^ 1;
  assert.throws(() => open(corrupt.toString('base64')));
  settings.credentials = ciphertext;
  const raw = Buffer.from('{"event":"payment.captured"}');
  const sign = (key: string) => createHmac('sha256', key).update(raw).digest('hex');
  assert.equal(webhookMode(settings, raw, sign(live.webhook)), 'live');
  assert.equal(webhookMode(settings, raw, sign(process.env.RAZORPAY_WEBHOOK_SECRET!)), 'test');
  assert.equal(webhookMode(settings, raw, sign('untrusted')), null);
  assert.deepEqual(visibleStatuses('live'), ['LIVE_ACTIVE']);
  assert.ok(visibleStatuses('test').includes('LIVE_ACTIVE'));
});

test('billing rejects stale edits, live without credentials and invalid prices, and audits changes', async (t) => {
  const { Billing } = await import('@/models/payment/billing.model');
  const { AdminAuditLog } = await import('@/models/index');
  const { default: db } = await import('@/utils/sequelize');
  const { changeBilling } = await import('../billing.controller');
  const settings = Billing.build({
    id: 1,
    mode: 'test',
    amount: 29900,
    revision: 1,
    enabled: true,
  });
  t.mock.method(settings, 'save', async () => settings);
  t.mock.method(Billing, 'findByPk', async () => settings);
  const audit = t.mock.method(AdminAuditLog, 'create', async () => ({}));
  t.mock.method(db, 'transaction', (fn: (tx: object) => unknown) =>
    fn({ LOCK: { UPDATE: 'UPDATE' } })
  );
  async function run(body: object) {
    let code = 200;
    const response = {
      status(n: number) {
        code = n;
        return this;
      },
      json() {},
      sendStatus(n: number) {
        code = n;
      },
    };
    await changeBilling(
      { user: { userid: 4 }, body } as Parameters<typeof changeBilling>[0],
      response as Parameters<typeof changeBilling>[1]
    );
    return code;
  }
  assert.equal(await run({ action: 'mode', revision: 1, mode: 'live', confirm: 'LIVE' }), 409);
  assert.equal(await run({ action: 'plan', revision: 1, amount: -1, enabled: true }), 409);
  assert.equal(await run({ action: 'plan', revision: 1, amount: 39900, enabled: false }), 200);
  assert.equal(await run({ action: 'plan', revision: 1, amount: 29900, enabled: true }), 409);
  assert.equal(settings.amount, 39900);
  assert.equal(settings.enabled, false);
  assert.equal(settings.mode, 'test');
  assert.equal(audit.mock.callCount(), 1);
});
