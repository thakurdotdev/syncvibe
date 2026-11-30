import { Op } from 'sequelize';
import { AppCrashReport, User } from '@/models';
import { AdminError } from '../admin.errors';

const userInclude = { model: User, as: 'user', attributes: ['userid', 'name', 'username'] };

type CrashRow = AppCrashReport & { user?: User | null };

const userOf = (row: CrashRow) =>
  row.user ? { userid: row.user.userid, name: row.user.name, username: row.user.username } : null;

/** Crash reports sent by the app, newest first, `limit` at a time. Traces only in the detail. */
export const listCrashes = async ({
  beforeId,
  userId,
  limit = 30,
}: {
  beforeId: number | null;
  userId?: number;
  limit?: number;
}) => {
  const rows = (await AppCrashReport.findAll({
    attributes: { exclude: ['trace'] },
    where: {
      ...(beforeId ? { id: { [Op.lt]: beforeId } } : {}),
      ...(userId ? { userId } : {}),
    },
    include: [userInclude],
    order: [['id', 'DESC']],
    limit,
  })) as CrashRow[];

  return {
    crashes: rows.map((row) => ({
      id: row.id,
      at: row.createdAt,
      happenedAt: row.happenedAt,
      appVersion: row.appVersion,
      kind: row.kind,
      reason: row.reason,
      description: row.description,
      message: row.message?.slice(0, 300) ?? null,
      user: userOf(row),
    })),
    nextBefore: rows.length === limit ? rows[rows.length - 1]!.id : null,
  };
};

export const getCrash = async (id: number) => {
  const row = (await AppCrashReport.findByPk(id, { include: [userInclude] })) as CrashRow | null;
  if (!row) throw new AdminError('That crash report no longer exists', 404);
  return {
    id: row.id,
    at: row.createdAt,
    happenedAt: row.happenedAt,
    appVersion: row.appVersion,
    kind: row.kind,
    reason: row.reason,
    description: row.description,
    message: row.message,
    trace: row.trace,
    user: userOf(row),
  };
};
