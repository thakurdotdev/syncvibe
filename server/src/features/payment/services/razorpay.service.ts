import type { Mode } from '@/models/payment/billing.model';
import Razorpay from 'razorpay';
import crypto from 'node:crypto';

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_TEST_API_KEY,
  key_secret: process.env.RAZORPAY_TEST_API_SECRET,
});

export function liveConfigured() {
  const {
    RAZORPAY_LIVE_API_KEY: key,
    RAZORPAY_LIVE_API_SECRET: secret,
    RAZORPAY_LIVE_WEBHOOK_SECRET: webhook,
  } = process.env;
  return !!(
    key?.startsWith('rzp_live_') &&
    secret?.trim() &&
    (webhook?.trim().length ?? 0) >= 16 &&
    webhook !== process.env.RAZORPAY_WEBHOOK_SECRET
  );
}

export function gateway(mode: Mode) {
  if (mode === 'test') {
    const key = process.env.RAZORPAY_TEST_API_KEY;
    if (!key?.startsWith('rzp_test_')) throw new Error('Test key required');
    return { key, client: razorpay };
  }
  if (!liveConfigured()) throw new Error('Live configuration missing');
  const key = process.env.RAZORPAY_LIVE_API_KEY!;
  return {
    key,
    client: new Razorpay({ key_id: key, key_secret: process.env.RAZORPAY_LIVE_API_SECRET! }),
  };
}

export async function validateLive(priorOrder?: string) {
  const { client } = gateway('live');
  if (priorOrder) await client.orders.fetch(priorOrder);
  else await client.orders.all({ count: 1 });
}

export function webhookMode(rawBody: Buffer, signature: string): Mode | null {
  const test = process.env.RAZORPAY_WEBHOOK_SECRET;
  const live = process.env.RAZORPAY_LIVE_WEBHOOK_SECRET;
  if (test && verifyWebhookSignature(rawBody, signature, test)) return 'test';
  if (live && live !== test && verifyWebhookSignature(rawBody, signature, live)) return 'live';
  return null;
}

const verifyWebhookSignature = (rawBody: Buffer, signature: string, secret: string): boolean => {
  try {
    const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString() : rawBody;
    const expectedSignature = crypto.createHmac('sha256', secret).update(bodyStr).digest('hex');
    const sigBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expectedSignature);

    if (sigBuffer.length !== expectedBuffer.length) {
      return false;
    }

    return crypto.timingSafeEqual(sigBuffer, expectedBuffer);
  } catch {
    return false;
  }
};

export { razorpay };
