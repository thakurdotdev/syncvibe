type Attempt = {
  id: string;
  order_id?: string | null;
  amount: number | string;
  currency: string;
  status: string;
  captured: boolean;
};

export function resolveAttempts(
  order: { razorpayOrderId: string; amount: number; currency: string },
  attempts: Attempt[]
) {
  for (const attempt of attempts) {
    if (
      !attempt.id ||
      attempt.order_id !== order.razorpayOrderId ||
      Number(attempt.amount) !== order.amount ||
      attempt.currency !== order.currency
    )
      throw new Error('Payment details do not match order');
  }
  const paid = attempts.find((a) => a.status === 'captured' && a.captured);
  if (paid) return { status: 'PAID', id: paid.id } as const;
  if (attempts.some((a) => a.status !== 'failed')) return { status: 'PENDING' } as const;
  return { status: attempts.length ? 'FAILED' : 'OPEN' } as const;
}

export function nextExpiry(now: Date, previous?: Date) {
  const end = new Date(Math.max(now.getTime(), previous?.getTime() ?? 0));
  end.setUTCFullYear(end.getUTCFullYear() + 1);
  return end;
}

// Coalesce double taps before they consume multiple database connections.
export function singleFlight<T>() {
  const requests = new Map<number, Promise<T>>();
  return (id: number, start: () => Promise<T>) => {
    const existing = requests.get(id);
    if (existing) return existing;
    const request = start().finally(() => requests.delete(id));
    requests.set(id, request);
    return request;
  };
}
