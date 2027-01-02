import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
export type Credentials = { key: string; secret: string; webhook: string };
function getKey() {
  const root = process.env.BETTER_AUTH_SECRET;
  if (!root || root.length < 32) throw new Error('Missing server key');
  return Buffer.from(hkdfSync('sha256', root, 'SyncVibe', 'Razorpay live credentials v1', 32));
}
export function seal(value: Credentials) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}
export function open(value: string) {
  const bytes = Buffer.from(value, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', getKey(), bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString()
  ) as Credentials;
}
