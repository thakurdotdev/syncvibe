export type PaymentStatus = 'PAID' | 'FAILED' | 'PENDING' | 'OPEN';

export function checkoutMarker(value: string | null) {
  const [started, id] = value?.split(':') ?? [];
  const paymentId = Number(id);
  if (!Number.isSafeInteger(paymentId) || paymentId <= 0) return null;
  return { paymentId, started: Number(started) || 0 };
}

export function recoveryState(status: PaymentStatus, started: number, now: number) {
  // Allow time for a bank handoff to appear in the gateway's order history.
  if (status === 'OPEN' && now - started < 30000) return 'PENDING';
  return status;
}
