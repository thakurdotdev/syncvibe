import type { Request, Response } from 'express';
import sequelize from '@/utils/sequelize';
import { billing, type Mode } from '@/models/payment/billing.model';
import { webhookMode } from './services/razorpay.service';
import { settleCapture, markPaymentFailed, getPaymentByOrderId } from './services/payment.service';

import { emitToUser } from '@/utils/socket-emitter';

const handlePaymentFailed = async (razorpayOrderId: string, res: Response): Promise<void> => {
  const transaction = await sequelize.transaction();

  try {
    const { updated, payment } = await markPaymentFailed(razorpayOrderId, transaction);
    await transaction.commit();

    if (updated && payment) {
      emitToUser(payment.userid, 'payment-failed', {
        status: 'FAILED',
        paymentId: payment.paymentid,
        message: 'Payment failed',
      });
    }

    res.status(200).json({ message: updated ? 'Payment failure recorded' : 'Already processed' });
  } catch (error) {
    await transaction.rollback();

    if ((error as Error).message?.includes('not found')) {
      console.warn('Webhook: Payment not found for failure, ignoring:', razorpayOrderId);
      res.status(200).json({ message: 'Payment not found, ignored' });
      return;
    }

    console.error('Webhook payment.failed error:', error);
    res.status(500).json({ message: 'Internal error' });
  }
};

export const handleRazorpayWebhook = async (req: Request, res: Response): Promise<void> => {
  const signature = req.headers['x-razorpay-signature'] as string | undefined;
  if (!signature) {
    res.status(400).json({ message: 'Missing signature' });
    return;
  }

  const rawBody = req.body as Buffer;
  if (!Buffer.isBuffer(rawBody)) {
    res.status(400).json({ message: 'Invalid body format' });
    return;
  }

  let mode: Mode | null;
  try {
    mode = webhookMode(await billing(), rawBody, signature);
    if (!mode) {
      res.status(400).json({ message: 'Invalid signature' });
      return;
    }
  } catch {
    res.status(400).json({ message: 'Invalid signature' });
    return;
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody.toString()) as Record<string, unknown>;
  } catch {
    res.status(400).json({ message: 'Invalid JSON' });
    return;
  }

  const event = payload.event as string;
  const paymentPayload = payload.payload as Record<string, unknown> | undefined;
  const paymentWrapper = paymentPayload?.payment as Record<string, unknown> | undefined;
  const paymentEntity = paymentWrapper?.entity as Record<string, unknown> | undefined;

  if (!paymentEntity) {
    res.status(200).json({ message: 'Event ignored' });
    return;
  }

  const razorpayOrderId = paymentEntity.order_id as string;
  const razorpayPaymentId = paymentEntity.id as string;

  if (!razorpayOrderId) {
    res.status(200).json({ message: 'Ignored: no order_id' });
    return;
  }

  if (event === 'payment.captured') {
    try {
      const { updated } = await settleCapture(
        razorpayOrderId,
        razorpayPaymentId,
        Number(paymentEntity.amount),
        String(paymentEntity.currency),
        mode
      );
      res.json({ message: updated ? 'Payment captured' : 'Already processed' });
    } catch {
      res.status(500).json({ message: 'Could not reconcile capture' });
    }
    return;
  }

  if (event === 'payment.failed') {
    const order = await getPaymentByOrderId(razorpayOrderId);
    if (order?.mode !== mode) {
      res.sendStatus(400);
      return;
    }
    await handlePaymentFailed(razorpayOrderId, res);
    return;
  }

  res.status(200).json({ message: 'Event ignored' });
};
