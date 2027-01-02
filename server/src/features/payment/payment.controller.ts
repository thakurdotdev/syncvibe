import type { Request, Response } from 'express';

import { Plan, Payment } from '@/models/index';
import { reserveOrder, reconcile } from './services/payment.service';
import { getUserEntitlement } from '@/services/entitlement.service';

export const createOrder = async (req: Request, res: Response): Promise<void> => {
  try {
    const reservation = await reserveOrder(req.user!.userid);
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
    res.json({
      paymentId: payment.paymentid,
      orderId: payment.razorpayOrderId,
      amount: payment.amount,
      currency: payment.currency,
      key: process.env.RAZORPAY_TEST_API_KEY,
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
    res.json({ status, paymentId: paymentid });
  } catch {
    res.status(503).json({ message: 'Could not confirm payment' });
  }
};

export const getEntitlement = async (req: Request, res: Response): Promise<void> => {
  try {
    const userid = req.user!.userid;
    const entitlement = await getUserEntitlement(userid);
    res.json(entitlement ?? { plan: { code: 'FREE', name: 'Free' } });
  } catch (error) {
    console.error('Failed to fetch entitlement:', error);
    res.status(500).json({ message: 'Failed to fetch entitlement' });
  }
};

export const getPlans = async (_req: Request, res: Response): Promise<void> => {
  try {
    const plans = await Plan.findAll({ order: [['planid', 'ASC']] });
    res.json(plans);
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
