import { hasPermission, roleOf } from '@/features/admin/admin.permissions';
import { AdminAuditLog } from '@/models';
import { AssistantAccess } from '@/models/assistant-access.model';
import sequelize from '@/utils/sequelize';

export async function accessFor(user: Pick<Express.User, 'email' | 'verified'>) {
  const setting = await AssistantAccess.findByPk(1);
  const everyone = setting?.get('everyone') === true;
  return {
    everyone,
    ownerMode: !everyone && roleOf(user) === 'owner',
    allowed: everyone || hasPermission(user, 'assistant.manage'),
  };
}

export async function setAccess(actorId: number, everyone: boolean) {
  await sequelize.transaction(async (transaction) => {
    await AssistantAccess.upsert({ id: 1, everyone }, { transaction });
    await AdminAuditLog.create(
      {
        actorId,
        action: 'assistant.access',
        targetLabel: 'Voice assistant',
        details: { everyone },
      },
      { transaction }
    );
  });
}
