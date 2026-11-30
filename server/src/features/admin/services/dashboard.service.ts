import { col, fn, Op } from 'sequelize';
import { AppCrashReport, Message, PlayEvent, User } from '@/models';
import { getIO } from '@/utils/socket-emitter';
import type { SocketIdentity } from '@/socket/auth';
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

const perDay = (column: string) => fn('date_trunc', 'day', col(column));

/** The portal's first screen: counts, and two charts over the last two weeks. */
export const getDashboard = async () => {
  const now = Date.now();
  const dayAgo = new Date(now - DAY_MS);
  const weekAgo = new Date(now - 7 * DAY_MS);
  const monthAgo = new Date(now - 30 * DAY_MS);
  const chartStart = new Date(now - CHART_DAYS * DAY_MS);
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
  ] = await Promise.all([
    User.count({ where: { isDeleted: false } }),
    User.count({ where: { isDeleted: false, verified: true } }),
    User.count({ where: { isDeleted: false, ...suspendedNow } }),
    User.count({ where: { isDeleted: false, createdAt: { [Op.gte]: weekAgo } } }),
    User.count({ where: { isDeleted: false, createdAt: { [Op.gte]: monthAgo } } }),
    PlayEvent.count({ distinct: true, col: 'userId', where: { startedAt: { [Op.gte]: dayAgo } } }),
    PlayEvent.count({ distinct: true, col: 'userId', where: { startedAt: { [Op.gte]: weekAgo } } }),
    PlayEvent.count({ where: { startedAt: { [Op.gte]: dayAgo } } }),
    PlayEvent.count({ where: { startedAt: { [Op.gte]: weekAgo } } }),
    Message.count({ where: { createdAt: { [Op.gte]: dayAgo } } }),
    AppCrashReport.count({ where: { createdAt: { [Op.gte]: weekAgo } } }),
    User.findAll({
      attributes: [
        [perDay('createdAt'), 'day'],
        [fn('count', col('userid')), 'count'],
      ],
      where: { isDeleted: false, createdAt: { [Op.gte]: chartStart } },
      group: [perDay('createdAt')],
      raw: true,
    }) as unknown as Promise<{ day: Date; count: string }[]>,
    PlayEvent.findAll({
      attributes: [
        [perDay('startedAt'), 'day'],
        [fn('count', fn('distinct', col('userId'))), 'count'],
      ],
      where: { startedAt: { [Op.gte]: chartStart } },
      group: [perDay('startedAt')],
      raw: true,
    }) as unknown as Promise<{ day: Date; count: string }[]>,
  ]);

  return {
    users: { total, verified, suspended, newThisWeek, newThisMonth },
    listening: { listenersToday, listenersThisWeek, playsToday, playsThisWeek },
    messagesToday,
    crashesThisWeek,
    onlineNow: onlineNow(),
    signupsByDay: fillDays(signupRows, CHART_DAYS),
    listenersByDay: fillDays(listenerRows, CHART_DAYS),
  };
};
