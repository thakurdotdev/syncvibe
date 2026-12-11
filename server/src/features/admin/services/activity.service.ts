import { crashReportWhere } from '@/features/diagnostics/crash-report';
import { Op } from 'sequelize';
import { AppCrashReport, LoginLog, PlayEvent, Song, SongLike } from '@/models';
import { mergeTimeline } from '../admin.logic';
import { auditEntriesFor } from './audit.service';
import { findTargetUser } from './users.service';

/** Items fetched from each source for one page. */
const PER_SOURCE = 30;

interface SongRef {
  id: string;
  name: string | null;
  artist: string | null;
}

/** What one account did, newest first. Never the content of messages. */
export type ActivityItem =
  | { type: 'joined'; at: Date }
  | {
      type: 'signed_in';
      at: Date;
      method: string | null;
      device: string;
      detail: string | null;
      /** Only with `users.view_private`. */
      location?: string | null;
      ipAddress?: string | null;
    }
  | {
      type: 'played';
      at: Date;
      song: SongRef | null;
      playedMs: number;
      durationMs: number | null;
      endReason: string;
      source: string;
      platform: string;
    }
  | { type: 'liked'; at: Date; song: SongRef | null }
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

const songRef = (song: Song | null | undefined): SongRef | null =>
  song ? { id: song.songId, name: song.name, artist: song.artistNames } : null;

const songInclude = {
  model: Song,
  as: 'song',
  attributes: ['songId', 'name', 'artistNames'],
};

const olderThan = (before: Date | null) => (before ? { [Op.lt]: before } : { [Op.ne]: null });

export const getUserActivity = async (
  userid: number,
  before: Date | null,
  includePrivate: boolean
) => {
  const user = await findTargetUser(userid);

  const [signIns, plays, likes, crashes, adminActions] = await Promise.all([
    LoginLog.findAll({
      where: { userid, createdAt: olderThan(before) },
      order: [['createdAt', 'DESC']],
      limit: PER_SOURCE,
    }),
    PlayEvent.findAll({
      where: { userId: userid, startedAt: olderThan(before) },
      include: [songInclude],
      order: [['startedAt', 'DESC']],
      limit: PER_SOURCE,
    }),
    SongLike.findAll({
      where: { userId: userid, createdAt: olderThan(before) },
      include: [songInclude],
      order: [['createdAt', 'DESC']],
      limit: PER_SOURCE,
    }),
    AppCrashReport.findAll({
      where: { ...crashReportWhere, userId: userid, createdAt: olderThan(before) },
      attributes: ['id', 'kind', 'reason', 'appVersion', 'createdAt'],
      order: [['createdAt', 'DESC']],
      limit: PER_SOURCE,
    }),
    auditEntriesFor(userid, before, PER_SOURCE),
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
      ...(includePrivate ? { location: row.location, ipAddress: row.ipaddress } : {}),
    })),
    plays.map((row) => ({
      type: 'played' as const,
      at: row.startedAt,
      song: songRef((row as PlayEvent & { song?: Song }).song),
      playedMs: row.playedMs,
      durationMs: row.durationMs,
      endReason: row.endReason,
      source: row.source,
      platform: row.platform,
    })),
    likes.map((row) => ({
      type: 'liked' as const,
      at: row.createdAt,
      song: songRef((row as SongLike & { song?: Song }).song),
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
