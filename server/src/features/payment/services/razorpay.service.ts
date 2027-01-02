import type { Billing, Mode } from '@/models/payment/billing.model';
import { open, type Credentials } from './credentials';
import Razorpay from 'razorpay';
import crypto from 'node:crypto';

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_TEST_API_KEY,
  key_secret: process.env.RAZORPAY_TEST_API_SECRET,
});

export function gateway(settings: Billing, mode: Mode) {
  if (mode === 'test') {
    const key = process.env.RAZORPAY_TEST_API_KEY;
    if (!key?.startsWith('rzp_test_')) throw new Error('Test key required');
    return { key, client: razorpay };
  }
  if (!settings.credentials) throw new Error('Live credentials missing');
  const { key, secret } = open(settings.credentials);
  if (!key.startsWith('rzp_live_')) throw new Error('Live key required');
  return { key, client: new Razorpay({ key_id: key, key_secret: secret }) };
}

export async function validateLive({ key, secret, webhook }: Credentials, priorOrder?: string) {
  if (
    !/^rzp_live_[a-zA-Z0-9]+$/.test(key) ||
    !secret ||
    webhook.length < 16 ||
    webhook === process.env.RAZORPAY_WEBHOOK_SECRET
  )
    throw new Error('Invalid live configuration');
  const client = new Razorpay({ key_id: key, key_secret: secret });
  // A rotated key must still read this merchant's outstanding orders.
  if (priorOrder) await client.orders.fetch(priorOrder);
  else await client.orders.all({ count: 1 });
}

export function webhookMode(settings: Billing, rawBody: Buffer, signature: string): Mode | null {
  const test = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (test && verifyWebhookSignature(rawBody, signature, test)) return 'test';
  if (
    settings.credentials &&
    verifyWebhookSignature(rawBody, signature, open(settings.credentials).webhook)
  )
    return 'live';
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
