import type { Request, Response } from 'express';
import { Op } from 'sequelize';
import { AdminAuditLog, Payment, Plan, User, UserEntitlement } from '@/models/index';
import sequelize from '@/utils/sequelize';
import { accessStatus, billing } from '@/models/payment/billing.model';
import { seal } from './services/credentials';
import { validateLive, gateway } from './services/razorpay.service';
import { emitToUser } from '@/utils/socket-emitter';

export async function getBilling(_req: Request, res: Response) {
  const settings = await billing();
  const { mode, amount, enabled, revision } = settings;
  const pro = await Plan.findOne({ where: { code: 'PRO' } });
  if (!pro) {
    res.sendStatus(503);
    return;
  }
  const [members, liveTotal, testCount] = await Promise.all([
    UserEntitlement.count({
      where: {
        planid: pro.planid,
        status: accessStatus(mode),
        [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: new Date() } }],
      },
    }),
    Payment.sum('amount', { where: { mode: 'live', status: 'PAID' } }),
    Payment.count({ where: { mode: 'test', status: 'PAID' } }),
  ]);
  res.json({
    mode,
    amount,
    enabled,
    revision,
    liveConfigured: !!settings.credentials,
    members,
    liveTotal: liveTotal || 0,
    testCount,
  });
}

export async function changeBilling(req: Request, res: Response) {
  const { action, revision, mode, amount, enabled, userid, days } = req.body ?? {};
  const actorId = req.user!.userid;
  let encrypted: string | undefined;
  if (action === 'credentials') {
    const { key, secret, webhook } = req.body;
    if (
      ![key, secret, webhook].every((x) => typeof x === 'string' && x.length > 0 && x.length <= 256)
    ) {
      res.sendStatus(400);
      return;
    }
    try {
      const lastLive = await Payment.findOne({
        where: { mode: 'live' },
        order: [['paymentid', 'DESC']],
        attributes: ['razorpayOrderId'],
      });
      await validateLive({ key, secret, webhook }, lastLive?.razorpayOrderId);
      encrypted = seal({ key, secret, webhook });
    } catch {
      res.status(400).json({
        message:
          'Check the live key pair and use a separate webhook secret of at least 16 characters.',
      });
      return;
    }
  }
  try {
    await sequelize.transaction(async (transaction) => {
      const settings = await billing(transaction, true);
      if (settings.revision !== revision) throw new Error('stale');
      let targetUserId: number | null = null;
      let targetLabel = 'Pro';
      const details: Record<string, unknown> = { mode: settings.mode };
      if (action === 'credentials' && encrypted) {
        if (settings.mode !== 'test') throw new Error('already configured');
        settings.credentials = encrypted;
      } else if (action === 'mode' && ['test', 'live'].includes(mode)) {
        gateway(settings, mode);
        if (mode === 'live' && req.body.confirm !== 'LIVE') throw new Error('confirmation');
        details.next = mode;
        settings.mode = mode;
      } else if (
        action === 'plan' &&
        Number.isInteger(amount) &&
        amount >= 100 &&
        amount <= 10000000 &&
        amount % 100 === 0 &&
        typeof enabled === 'boolean'
      ) {
        details.previousAmount = settings.amount;
        details.amount = amount;
        details.enabled = enabled;
        settings.amount = amount;
        settings.enabled = enabled;
      } else if (
        (action === 'extend' || action === 'revoke') &&
        Number.isSafeInteger(userid) &&
        userid > 0
      ) {
        const user = await User.findOne({
          where: { userid },
          attributes: ['userid', 'username'],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        const plan = await Plan.findOne({ where: { code: 'PRO' }, transaction });
        if (!user || !plan) throw new Error('missing');
        targetUserId = userid;
        targetLabel = '@' + user.username;
        const where = { userid, planid: plan.planid, status: accessStatus(settings.mode) };
        const row = await UserEntitlement.findOne({
          where,
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        const now = new Date();
        details.previousExpiry = row?.expiresAt ?? null;
        if (action === 'revoke') {
          if (!row) throw new Error('no membership');
          await row.update({ status: 'EXPIRED', expiresAt: now }, { transaction });
        } else {
          if (!Number.isInteger(days) || days < 1 || days > 3650 || row?.expiresAt === null)
            throw new Error('invalid extension');
          const base = Math.max(now.getTime(), row?.expiresAt?.getTime() ?? 0);
          const expiresAt = new Date(base + days * 86400000);
          details.days = days;
          if (row)
            await row.update(
              { expiresAt, startsAt: base === now.getTime() ? now : row.startsAt },
              { transaction }
            );
          else
            await UserEntitlement.create(
              { ...where, startsAt: now, expiresAt, paymentid: null },
              { transaction }
            );
        }
      } else throw new Error('invalid action');
      settings.revision++;
      await settings.save({ transaction });
      await AdminAuditLog.create(
        { actorId, action: 'billing.' + action, targetLabel, targetUserId, details },
        { transaction }
      );
    });
  } catch {
    res
      .status(409)
      .json({ message: 'Could not apply the change. Refresh and check the current settings.' });
    return;
  }
  if (action === 'extend' || action === 'revoke') emitToUser(userid, 'membership-changed', {});
  res.json({ success: true });
}
