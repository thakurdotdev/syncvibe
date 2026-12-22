import { crashReportWhere } from '@/features/diagnostics/crash-report';
import { Op } from 'sequelize';
import { AppCrashReport, LoginLog } from '@/models';
import { mergeTimeline } from '../admin.logic';
import { auditEntriesFor } from './audit.service';
import { findTargetUser } from './users.service';

/** Items fetched from each source for one page. */
const PER_SOURCE = 30;

/** What one account did, newest first. Never the content of messages. */
export type ActivityItem =
  | { type: 'joined'; at: Date }
  | {
      type: 'signed_in';
      at: Date;
      method: string | null;
      device: string;
      detail: string | null;
    }
  | {
      type: 'crash';
      at: Date;
      id: number;
      kind: string;
      reason: string | null;
      appVersion: string | null;
    }
  | {
      type: 'admin';
      at: Date;
      action: string;
      reason: string | null;
      actor: { userid: number; name: string } | null;
    };

const olderThan = (before: Date | null) => (before ? { [Op.lt]: before } : { [Op.ne]: null });

export const getUserActivity = async (
  userid: number,
  before: Date | null,
  access: { crashes: boolean; audit: boolean }
) => {
  const user = await findTargetUser(userid);

  const [signIns, crashes, adminActions] = await Promise.all([
    LoginLog.findAll({
      where: { userid, createdAt: olderThan(before) },
      order: [['createdAt', 'DESC']],
      limit: PER_SOURCE,
    }),
    access.crashes
      ? AppCrashReport.findAll({
          where: { ...crashReportWhere, userId: userid, createdAt: olderThan(before) },
          attributes: ['id', 'kind', 'reason', 'appVersion', 'createdAt'],
          order: [['createdAt', 'DESC']],
          limit: PER_SOURCE,
        })
      : [],
    access.audit ? auditEntriesFor(userid, before, PER_SOURCE) : [],
  ]);

  const joined: ActivityItem[] =
    user.createdAt && (!before || user.createdAt < before)
      ? [{ type: 'joined', at: user.createdAt }]
      : [];

  const sources: ActivityItem[][] = [
    signIns.map((row) => ({
      type: 'signed_in' as const,
      at: row.createdAt,
      method: row.loginType,
      device: row.browser,
      detail: row.os || null,
    })),
    crashes.map((row) => ({
      type: 'crash' as const,
      at: row.createdAt,
      id: row.id,
      kind: row.kind,
      reason: row.reason,
      appVersion: row.appVersion,
    })),
    adminActions.map((entry) => ({
      type: 'admin' as const,
      at: entry.at,
      action: entry.action,
      reason: entry.reason,
      actor: entry.actor ? { userid: entry.actor.userid, name: entry.actor.name } : null,
    })),
    joined,
  ];

  return mergeTimeline(sources, PER_SOURCE);
};
