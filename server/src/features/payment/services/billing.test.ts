import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

process.env.DATABASE_URL = 'postgres://localhost:1/billing_test';

process.env.RAZORPAY_TEST_API_KEY = 'rzp_test_mock';
process.env.RAZORPAY_TEST_API_SECRET = 'test-only';
process.env.RAZORPAY_WEBHOOK_SECRET = 'webhook-test-only';

test('only Shipyard environment variables configure live payments and webhook modes stay separate', async () => {
  const { visibleStatuses } = await import('@/models/payment/billing.model');
  const { gateway, webhookMode, liveConfigured } = await import('./razorpay.service');
  delete process.env.RAZORPAY_LIVE_API_KEY;
  assert.throws(() => gateway('live'));
  process.env.RAZORPAY_LIVE_API_KEY = 'rzp_live_mock';
  process.env.RAZORPAY_LIVE_API_SECRET = 'mock';
  process.env.RAZORPAY_LIVE_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;
  assert.equal(liveConfigured(), false);
  process.env.RAZORPAY_LIVE_WEBHOOK_SECRET = 'separate-live-webhook';
  assert.equal(gateway('live').key, 'rzp_live_mock');
  const raw = Buffer.from('{"event":"payment.captured"}');
  const sign = (key: string) => createHmac('sha256', key).update(raw).digest('hex');
  assert.equal(webhookMode(raw, sign('separate-live-webhook')), 'live');
  assert.equal(webhookMode(raw, sign(process.env.RAZORPAY_WEBHOOK_SECRET!)), 'test');
  assert.equal(webhookMode(raw, sign('untrusted')), null);
  assert.deepEqual(visibleStatuses('live'), ['LIVE_ACTIVE']);
  assert.ok(visibleStatuses('test').includes('LIVE_ACTIVE'));
});

test('billing rejects stale edits, live without credentials and invalid prices, and audits changes', async (t) => {
  delete process.env.RAZORPAY_LIVE_API_KEY;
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
  assert.equal(await run({ action: 'credentials', revision: 1 }), 409);
  assert.equal(await run({ action: 'mode', revision: 1, mode: 'live', confirm: 'LIVE' }), 409);
  assert.equal(await run({ action: 'plan', revision: 1, amount: -1, enabled: true }), 409);
  assert.equal(await run({ action: 'plan', revision: 1, amount: 39900, enabled: false }), 200);
  assert.equal(await run({ action: 'plan', revision: 1, amount: 29900, enabled: true }), 409);
  assert.equal(settings.amount, 39900);
  assert.equal(settings.enabled, false);
  assert.equal(settings.mode, 'test');
  assert.equal(audit.mock.callCount(), 1);
});

test('Pro list and count restrict membership mode and expiry before paging', async (t) => {
  const { User } = await import('@/models/index');
  const { default: db } = await import('@/utils/sequelize');
  const { activeProJoin } = await import('./active-pro');
  const statements: string[] = [];
  t.mock.method(db, 'query', async (sql: string) => {
    statements.push(sql);
    return sql.includes('count(') ? { count: 0 } : [];
  });
  for (const mode of ['test', 'live'] as const) {
    statements.length = 0;
    await User.findAndCountAll({
      attributes: ['userid'],
      where: { isDeleted: false },
      include: [activeProJoin(mode)],
      limit: 10,
      offset: 10,
    });
    assert.equal(statements.length, 2);
    for (const sql of statements) {
      assert.match(sql, /INNER JOIN "user_entitlements"/);
      assert.match(sql, /"code" = 'PRO'/);
      assert.match(sql, /"expiresAt" IS NULL OR "entitlements"."expiresAt" >/);
      assert.ok(sql.includes(mode === 'test' ? `"status" = 'ACTIVE'` : `"status" = 'LIVE_ACTIVE'`));
    }
    assert.ok(statements.some((sql) => sql.includes('LIMIT 10 OFFSET 10')));
  }
});
