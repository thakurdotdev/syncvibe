import { col, fn, Op } from 'sequelize';
import { crashReportWhere } from '@/features/diagnostics/crash-report';
import { AppCrashReport, Message, PlayEvent, User } from '@/models';
import { getIO } from '@/utils/socket-emitter';
import type { SocketIdentity } from '@/socket/auth';
import { getActivation, getListeningQuality } from './listening-analytics.service';
import { getReleaseHealth } from './release-analytics.service';
import { getRoomAnalytics } from './room-analytics.service';
import { fillDays } from '../admin.logic';

const DAY_MS = 24 * 60 * 60 * 1000;
const CHART_DAYS = 14;

/** People with at least one live connection right now. */
const onlineNow = (): number => {
  const people = new Set<number>();
  for (const socket of getIO()?.sockets.sockets.values() ?? []) {
    const identity = socket.data.identity as SocketIdentity | undefined;
    if (identity) people.add(identity.userId);
  }
  return people.size;
};

const perDay = (column: string) => fn('date_trunc', 'day', col(column), 'UTC');

/** Older builds omit the range and retain the original summary. */
export const getDashboard = async (range?: 7 | 30, canSeeCrashes = false) => {
  const now = Date.now();
  const today = new Date(new Date(now).toISOString().slice(0, 10));
  const dayStart = range ? today : new Date(now - DAY_MS);
  const weekAgo = new Date(now - 7 * DAY_MS);
  const monthAgo = new Date(now - 30 * DAY_MS);
  const days = range ?? CHART_DAYS;
  const chartStart = new Date(today.getTime() - (days - 1) * DAY_MS);
  const end = new Date(now);
  const analytics = range
    ? Promise.all([
        getActivation(new Date(now - range * DAY_MS), end),
        getListeningQuality(chartStart, end),
        getRoomAnalytics(chartStart, end),
        canSeeCrashes ? getReleaseHealth(end) : null,
      ]).then(([activation, listeningQuality, rooms, releases]) => ({
        activation,
        listeningQuality,
        rooms,
        releases,
      }))
    : null;
  const suspendedNow = {
    suspendedAt: { [Op.ne]: null },
    [Op.or]: [{ suspendedUntil: null }, { suspendedUntil: { [Op.gt]: new Date(now) } }],
  };

  const [
    total,
    verified,
    suspended,
    newThisWeek,
    newThisMonth,
    listenersToday,
    listenersThisWeek,
    playsToday,
    playsThisWeek,
    messagesToday,
    crashesThisWeek,
    signupRows,
    listenerRows,
    additional,
  ] = await Promise.all([
    User.count({ where: { isDeleted: false } }),
    User.count({ where: { isDeleted: false, verified: true } }),
    User.count({ where: { isDeleted: false, ...suspendedNow } }),
    User.count({ where: { isDeleted: false, createdAt: { [Op.gte]: weekAgo } } }),
    User.count({ where: { isDeleted: false, createdAt: { [Op.gte]: monthAgo } } }),
    PlayEvent.count({
      distinct: true,
      col: 'userId',
      where: { startedAt: { [Op.gte]: dayStart, [Op.lt]: end } },
    }),
    PlayEvent.count({
      distinct: true,
      col: 'userId',
      where: { startedAt: { [Op.gte]: weekAgo, [Op.lt]: end } },
    }),
    PlayEvent.count({ where: { startedAt: { [Op.gte]: dayStart, [Op.lt]: end } } }),
    PlayEvent.count({ where: { startedAt: { [Op.gte]: weekAgo, [Op.lt]: end } } }),
    Message.count({ where: { createdAt: { [Op.gte]: dayStart, [Op.lt]: end } } }),
    AppCrashReport.count({ where: { ...crashReportWhere, createdAt: { [Op.gte]: weekAgo } } }),
    User.findAll({
      attributes: [
        [perDay('createdAt'), 'day'],
        [fn('count', col('userid')), 'count'],
      ],
      where: { isDeleted: false, createdAt: { [Op.gte]: chartStart, [Op.lt]: end } },
      group: [perDay('createdAt')],
      raw: true,
    }) as unknown as Promise<{ day: Date; count: string }[]>,
    PlayEvent.findAll({
      attributes: [
        [perDay('startedAt'), 'day'],
        [fn('count', fn('distinct', col('userId'))), 'count'],
      ],
      where: { startedAt: { [Op.gte]: chartStart, [Op.lt]: end } },
      group: [perDay('startedAt')],
      raw: true,
    }) as unknown as Promise<{ day: Date; count: string }[]>,
    analytics,
  ]);

  return {
    users: { total, verified, suspended, newThisWeek, newThisMonth },
    listening: { listenersToday, listenersThisWeek, playsToday, playsThisWeek },
    messagesToday,
    crashesThisWeek,
    onlineNow: onlineNow(),
    signupsByDay: fillDays(signupRows, days, end),
    ...(additional ? { analytics: additional } : {}),
    listenersByDay: fillDays(listenerRows, days, end),
  };
};
