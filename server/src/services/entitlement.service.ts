import { billing, accessStatus, visibleStatuses, type Mode } from '@/models/payment/billing.model';
import { nextExpiry } from '@/features/payment/services/payment.logic';
import { Op, type Transaction } from 'sequelize';
import { UserEntitlement, Plan } from '@/models/index';

export interface PlanLimits {
  maxGroupMembers: number;
  realtimeChatEnabled: boolean;
  realtimeSyncEnabled: boolean;
}

export const getActiveEntitlement = async (
  userid: number | string,
  planCode: string,
  transaction?: Transaction,
  mode?: Mode
) => {
  const plan = await Plan.findOne({ where: { code: planCode }, transaction });
  if (!plan) return null;

  return UserEntitlement.findOne({
    transaction,
    where: {
      userid: Number(userid),
      planid: plan.planid,
      status: visibleStatuses(mode ?? (await billing(transaction)).mode),
      [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: new Date() } }],
    },
    include: [{ model: Plan, as: 'plan' }],
  });
};

export const createProEntitlement = async (
  userid: number | string,
  paymentid: number,
  transaction: Transaction,
  mode: Mode
) => {
  // In the caller's transaction: it already holds a connection, and waiting for a second one
  // from a small pool can stall every payment being processed.
  const plan = await Plan.findOne({ where: { code: 'PRO' }, transaction });
  if (!plan) {
    throw new Error('PRO plan not found');
  }

  const numericUserId = Number(userid);
  const existing = await UserEntitlement.findOne({
    where: {
      userid: numericUserId,
      planid: plan.planid,
      status: accessStatus(mode),
    },
    transaction,
    lock: transaction ? transaction.LOCK.UPDATE : undefined,
  });

  const now = new Date();
  const expiresAt = nextExpiry(now, existing?.expiresAt ?? undefined);
  if (existing) {
    // The partial unique index includes expired rows still marked ACTIVE.
    if (existing.paymentid !== paymentid && existing.expiresAt) {
      if (existing.expiresAt <= now) existing.startsAt = now;
      existing.expiresAt = expiresAt;
      existing.paymentid = paymentid;
      await existing.save({ transaction });
    }
    return { created: false, entitlement: existing };
  }

  const entitlement = await UserEntitlement.create(
    {
      userid: numericUserId,
      planid: plan.planid,
      paymentid,
      status: accessStatus(mode),
      startsAt: now,
      expiresAt,
    },
    { transaction: transaction ?? undefined }
  );

  return { created: true, entitlement };
};

export const hasFeatureAccess = async (
  userid: number | string,
  planCode: string
): Promise<boolean> => {
  const entitlement = await getActiveEntitlement(userid, planCode);
  return !!entitlement;
};

export const getUserEntitlement = async (userid: number | string) => {
  return UserEntitlement.findOne({
    where: {
      userid: Number(userid),
      status: visibleStatuses((await billing()).mode),
      [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: new Date() } }],
    },
    include: [{ model: Plan, as: 'plan' }],
    order: [
      ['status', 'DESC'],
      ['createdAt', 'DESC'],
    ],
  });
};

export const getUserPlanLimits = async (userid: number | string): Promise<Plan | null> => {
  const entitlement = await getUserEntitlement(userid);
  const planFromAssoc = (entitlement as unknown as { plan?: Plan })?.plan;
  if (planFromAssoc) {
    return planFromAssoc;
  }
  return Plan.findOne({ where: { code: 'FREE' } });
};
