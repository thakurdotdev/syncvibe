import { Op } from 'sequelize';
import { Feedback } from '@/models/feedback.model';
import { AdminError } from '../admin.errors';
import type { parseFeedback } from '../admin.validation';

export async function submitFeedback(input: ReturnType<typeof parseFeedback>) {
  await Feedback.create(input);
}

export async function listFeedback(reviewed: boolean, before: number | null) {
  const rows = await Feedback.findAll({
    where: { reviewed, ...(before ? { id: { [Op.lt]: before } } : {}) },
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
