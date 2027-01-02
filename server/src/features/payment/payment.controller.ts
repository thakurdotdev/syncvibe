import { billing } from '@/models/payment/billing.model';
import type { Request, Response } from 'express';

import { Plan, Payment } from '@/models/index';
import { reserveOrder, reconcile } from './services/payment.service';
import { getUserEntitlement } from '@/services/entitlement.service';

export const createOrder = async (req: Request, res: Response): Promise<void> => {
  try {
    const mode = req.body?.mode ?? 'test';
    const amount = req.body?.amount ?? 29900;
    const current = await billing();
    if (!current.enabled || current.mode !== mode || current.amount !== amount) {
      res.status(409).json({ message: 'Checkout changed. Refresh plans before continuing.' });
      return;
    }
    const reservation = await reserveOrder(req.user!.userid, mode, amount);
    if (!reservation) {
      res.status(400).json({ message: 'You already have an active PRO subscription' });
      return;
    }
    const { payment, resumed } = reservation;
    if (resumed) {
      const status = await reconcile(payment);
      if (status === 'PAID' || status === 'PENDING') {
        res.status(409).json({
          paymentId: payment.paymentid,
          status,
          message: status === 'PAID' ? 'Payment confirmed' : 'Payment awaiting confirmation',
        });
        return;
      }
    }
    if (payment.mode !== mode || payment.amount !== amount) {
      res.sendStatus(409);
      return;
    }
    res.json({
      mode,
      paymentId: payment.paymentid,
      orderId: payment.razorpayOrderId,
      amount: payment.amount,
      currency: payment.currency,
      key: reservation.key,
      resumed,
    });
  } catch {
    res.status(503).json({ message: 'Unable to prepare checkout' });
  }
};

export const checkPayment = async (req: Request, res: Response): Promise<void> => {
  const paymentid = Number(req.params.id);
  if (!Number.isSafeInteger(paymentid) || paymentid < 1) {
    res.sendStatus(400);
    return;
  }
  try {
    const payment = await Payment.findOne({ where: { userid: req.user!.userid, paymentid } });
    if (!payment) {
      res.sendStatus(404);
      return;
    }
    const status = await reconcile(payment);
    res.json({ status, paymentId: paymentid, mode: payment.mode, amount: payment.amount });
  } catch {
    res.status(503).json({ message: 'Could not confirm payment' });
  }
};

export const getEntitlement = async (req: Request, res: Response): Promise<void> => {
  try {
    const userid = req.user!.userid;
    const entitlement = await getUserEntitlement(userid);
    const { mode, amount, enabled } = await billing();
    const purchase = entitlement?.paymentid
      ? await Payment.findOne({
          where: { userid, paymentid: entitlement.paymentid },
          attributes: ['mode', 'amount'],
        })
      : null;
    res.set('Cache-Control', 'no-store').json({
      ...(entitlement?.toJSON() ?? { plan: { code: 'FREE', name: 'Free' } }),
      offer: { mode, amount, enabled },
      purchase,
    });
  } catch (error) {
    console.error('Failed to fetch entitlement:', error);
    res.status(500).json({ message: 'Failed to fetch entitlement' });
  }
};

export const getPlans = async (_req: Request, res: Response): Promise<void> => {
  try {
    const plans = await Plan.findAll({ order: [['planid', 'ASC']] });
    const { mode, amount, enabled } = await billing();
    res
      .set('Cache-Control', 'no-store')
      .json(plans.map((p) => (p.code === 'PRO' ? { ...p.toJSON(), mode, amount, enabled } : p)));
  } catch (error) {
    console.error('Failed to fetch plans:', error);
    res.status(500).json({ message: 'Failed to fetch plans' });
  }
};

export const getPaymentHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const userid = req.user!.userid;
    const payments = await Payment.findAll({
      where: { userid, status: ['PAID', 'FAILED'] },
      order: [['createdAt', 'DESC']],
      attributes: [
        'paymentid',
        'mode',
        'razorpayOrderId',
        'razorpayPaymentId',
        'amount',
        'currency',
        'status',
        'createdAt',
      ],
    });
    res.json(payments);
  } catch (error) {
    console.error('Failed to fetch payment history:', error);
    res.status(500).json({ message: 'Failed to fetch payment history' });
  }
};
