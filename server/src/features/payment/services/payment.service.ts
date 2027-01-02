import type { Transaction } from 'sequelize';
import { Payment, User } from '@/models/index';
import sequelize from '@/utils/sequelize';
import { getActiveEntitlement, createProEntitlement } from '@/services/entitlement.service';
import { emitToUser } from '@/utils/socket-emitter';
import { resolveAttempts, singleFlight } from './payment.logic';
import { billing, type Mode } from '@/models/payment/billing.model';
import { gateway } from './razorpay.service';

async function lockAccount(userid: number, transaction: Transaction) {
  const account = await User.findOne({
    where: { userid },
    attributes: ['userid'],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!account) throw new Error('Missing account');
}

async function bounded<T>(request: Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Gateway timeout')), 6000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function reserve(userid: number, expectedMode: Mode, expectedAmount: number) {
  return sequelize.transaction(async (transaction) => {
    const settings = await billing(transaction);
    if (!settings.enabled || settings.amount !== expectedAmount || settings.mode !== expectedMode)
      throw new Error('Offer changed');
    const { mode, amount } = settings;
    const { client, key } = gateway(settings, mode);
    await lockAccount(userid, transaction);
    if (await getActiveEntitlement(userid, 'PRO', transaction, mode)) return null;
    const last = await Payment.findOne({
      where: { userid, mode },
      order: [['paymentid', 'DESC']],
      transaction,
    });
    // A failed attempt doesn't close a Razorpay order. Reuse it across devices.
    if (last && last.status !== 'PAID') {
      if (last.amount === amount && last.currency === 'INR')
        return { payment: last, resumed: true, key };
      const { items } = await bounded(client.orders.fetchPayments(last.razorpayOrderId));
      const { status } = resolveAttempts(last, items);
      if (status === 'PAID' || status === 'PENDING') return { payment: last, resumed: true, key };
    }
    const remote = await bounded(
      client.orders.create({
        amount,
        currency: 'INR',
        notes: { userid: String(userid), planCode: 'PRO' },
      })
    );
    const payment = await Payment.create(
      {
        userid,
        razorpayOrderId: remote.id,
        amount,
        mode,
        currency: 'INR',
        status: 'CREATED',
      },
      { transaction }
    );
    return { payment, resumed: false, key };
  });
}

const orders = singleFlight<Awaited<ReturnType<typeof reserve>>>();
export const reserveOrder = (userid: number, mode: Mode = 'test', amount = 29900) =>
  orders(userid, () => reserve(userid, mode, amount));

export async function settleCapture(
  orderId: string,
  id: string,
  amount: number,
  currency: string,
  mode: Mode
) {
  if (!id) throw new Error('Missing payment id');
  const result = await sequelize.transaction(async (transaction) => {
    const { updated, payment } = await markPaymentPaid(orderId, id, transaction);
    if (
      payment.mode !== mode ||
      payment.amount !== amount ||
      payment.currency !== currency ||
      payment.razorpayPaymentId !== id
    )
      throw new Error('Capture mismatch');
    if (updated) {
      await lockAccount(payment.userid, transaction);
      await createProEntitlement(payment.userid, payment.paymentid, transaction, mode);
    }
    return { updated, payment };
  });
  if (result.updated) {
    try {
      emitToUser(result.payment.userid, 'payment-success', {
        status: 'PAID',
        mode: result.payment.mode,
        paymentId: result.payment.paymentid,
        plan: { code: 'PRO', name: 'Pro' },
      });
    } catch {
      console.error('Could not announce confirmed payment');
    }
  }
  return result;
}

const checks = singleFlight<'OPEN' | 'FAILED' | 'PENDING' | 'PAID'>();
export function reconcile(payment: Payment) {
  if (payment.status === 'PAID') return Promise.resolve('PAID' as const);
  return checks(payment.paymentid, async () => {
    const { client } = gateway(await billing(), payment.mode);
    const { items } = await bounded(client.orders.fetchPayments(payment.razorpayOrderId));
    const result = resolveAttempts(payment, items);
    if (result.status === 'PAID') {
      await settleCapture(
        payment.razorpayOrderId,
        result.id,
        payment.amount,
        payment.currency,
        payment.mode
      );
      return 'PAID';
    }
    // A webhook may have committed while Razorpay was answering.
    await payment.reload();
    return payment.status === 'PAID' ? 'PAID' : result.status;
  });
}

export const getPaymentByOrderId = async (
  razorpayOrderId: string,
  transaction: Transaction | null = null
) => {
  return Payment.findOne({
    where: { razorpayOrderId },
    lock: transaction ? transaction.LOCK.UPDATE : undefined,
    transaction: transaction ?? undefined,
  });
};

const markPaymentPaid = async (
  razorpayOrderId: string,
  razorpayPaymentId: string,
  transaction: Transaction | null = null
) => {
  const payment = await getPaymentByOrderId(razorpayOrderId, transaction);
  if (!payment) {
    throw new Error(`Payment not found for order: ${razorpayOrderId}`);
  }

  if (payment.status === 'PAID') {
    return { updated: false, payment };
  }

  payment.status = 'PAID';
  payment.razorpayPaymentId = razorpayPaymentId;
  payment.updatedAt = new Date();
  await payment.save({ transaction: transaction ?? undefined });

  return { updated: true, payment };
};

export const markPaymentFailed = async (
  razorpayOrderId: string,
  transaction: Transaction | null = null
) => {
  const payment = await getPaymentByOrderId(razorpayOrderId, transaction);
  if (!payment) {
    throw new Error(`Payment not found for order: ${razorpayOrderId}`);
  }

  if (payment.status === 'FAILED' || payment.status === 'PAID') {
    return { updated: false, payment };
  }

  payment.status = 'FAILED';
  payment.updatedAt = new Date();
  await payment.save({ transaction: transaction ?? undefined });

  return { updated: true, payment };
};
