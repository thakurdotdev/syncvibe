import { Op, type IncludeOptions } from 'sequelize';
import { Plan, UserEntitlement } from '@/models/index';
import { accessStatus, type Mode } from '@/models/payment/billing.model';

// There is at most one active row per user, plan and mode. Filter before pagination.
export function activeProJoin(mode: Mode, now = new Date()): IncludeOptions {
  return {
    model: UserEntitlement,
    as: 'entitlements',
    required: true,
    duplicating: false,
    attributes: [],
    where: {
      status: accessStatus(mode),
      [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: now } }],
    },
    include: [{ model: Plan, as: 'plan', required: true, attributes: [], where: { code: 'PRO' } }],
  };
}
