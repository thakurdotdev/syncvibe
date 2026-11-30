import { Op } from 'sequelize';
import { AdminAuditLog, User } from '@/models';

export type AdminAction =
  | 'user.suspend'
  | 'user.unsuspend'
  | 'user.revoke_sessions'
  | 'user.revoke_session'
  | 'user.reset_profile'
  | 'user.delete';

export interface AuditTarget {
  userid: number;
  name: string;
  username: string;
}

export const targetLabel = (target: AuditTarget) => `${target.name} (@${target.username})`;

/** Records one action taken from the portal. Rows are only ever added. */
export const recordAdminAction = async (entry: {
  actorId: number;
  action: AdminAction;
  target: AuditTarget;
  reason?: string | null;
  details?: Record<string, unknown> | null;
  ipAddress?: string | null;
}): Promise<void> => {
  await AdminAuditLog.create({
    actorId: entry.actorId,
    action: entry.action,
    targetUserId: entry.target.userid,
    targetLabel: targetLabel(entry.target),
    reason: entry.reason ?? null,
    details: entry.details ?? null,
    ipAddress: entry.ipAddress ?? null,
  });
};

export interface AuditEntry {
  id: number;
  at: Date;
  action: string;
  reason: string | null;
  details: Record<string, unknown> | null;
  actor: { userid: number; name: string; username: string } | null;
  target: { userid: number | null; label: string | null };
}

type AuditRow = AdminAuditLog & { actor?: User | null };

export const toAuditEntry = (row: AuditRow): AuditEntry => ({
  id: row.id,
  at: row.createdAt,
  action: row.action,
  reason: row.reason,
  details: row.details,
  actor: row.actor
    ? { userid: row.actor.userid, name: row.actor.name, username: row.actor.username }
    : null,
  target: { userid: row.targetUserId, label: row.targetLabel },
});

const actorInclude = {
  model: User,
  as: 'actor',
  attributes: ['userid', 'name', 'username'],
};

/** Newest first, `limit` at a time, before the entry with id `beforeId`. */
export const listAuditLog = async ({
  beforeId,
  targetUserId,
  limit = 30,
}: {
  beforeId: number | null;
  targetUserId?: number;
  limit?: number;
}) => {
  const rows = (await AdminAuditLog.findAll({
    where: {
      ...(beforeId ? { id: { [Op.lt]: beforeId } } : {}),
      ...(targetUserId ? { targetUserId } : {}),
    },
    include: [actorInclude],
    order: [['id', 'DESC']],
    limit,
  })) as AuditRow[];
  return {
    entries: rows.map(toAuditEntry),
    nextBefore: rows.length === limit ? rows[rows.length - 1]!.id : null,
  };
};

/** For a user's activity: what admins did to them, newest first. */
export const auditEntriesFor = async (targetUserId: number, before: Date | null, limit: number) =>
  (
    (await AdminAuditLog.findAll({
      where: { targetUserId, ...(before ? { createdAt: { [Op.lt]: before } } : {}) },
      include: [actorInclude],
      order: [['createdAt', 'DESC']],
      limit,
    })) as AuditRow[]
  ).map(toAuditEntry);
