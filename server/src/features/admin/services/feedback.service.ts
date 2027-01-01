import { User } from '@/models/index';
import { getActiveEntitlement } from '@/services/entitlement.service';
import { Op } from 'sequelize';
import { Feedback } from '@/models/feedback.model';
import { AdminError } from '../admin.errors';
import type { parseFeedback } from '../admin.validation';

Feedback.belongsTo(User, { foreignKey: 'supportUserId', as: 'contact' });
export async function submitFeedback(
  input: ReturnType<typeof parseFeedback>,
  supportUserId: number | null
) {
  if (supportUserId !== null && !(await getActiveEntitlement(supportUserId, 'PRO')))
    throw new AdminError('Priority support requires Pro');
  await Feedback.create({ ...input, supportUserId });
}

export async function listFeedback(
  reviewed: boolean,
  before: number | null,
  priority: boolean,
  privateAccess: boolean
) {
  const rows = await Feedback.findAll({
    include: privateAccess ? [{ model: User, as: 'contact', attributes: ['email'] }] : [],
    where: {
      reviewed,
      ...(priority ? { supportUserId: { [Op.ne]: null } } : {}),
      ...(before ? { id: { [Op.lt]: before } } : {}),
    },
    order: [['id', 'DESC']],
    limit: 26,
  });
  const items = rows.slice(0, 25);
  return { items, nextBefore: rows.length > 25 ? items.at(-1)?.get('id') : null };
}

export async function reviewFeedback(id: number, reviewed: boolean) {
  const [count] = await Feedback.update({ reviewed }, { where: { id } });
  if (!count) throw new AdminError('Feedback not found', 404);
}
