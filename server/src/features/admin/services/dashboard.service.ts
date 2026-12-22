import { col, fn, Op, literal, where } from 'sequelize';
import { crashReportWhere } from '@/features/diagnostics/crash-report';
import { AppCrashReport, Message, PlayEvent, Song, User } from '@/models';
import { getIO } from '@/utils/socket-emitter';
import type { SocketIdentity } from '@/socket/auth';
import { getActivation, getListeningQuality } from './listening-analytics.service';
import { getReleaseHealth, crashTime } from './release-analytics.service';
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

async function trends(start: Date, end: Date, today: Date, days: number) {
  const played = { startedAt: { [Op.gte]: start, [Op.lt]: end } };
  const sent = { type: { [Op.ne]: 'call' }, createdAt: { [Op.gte]: start, [Op.lt]: end } };
  const [plays, messages, platforms, completed, top] = await Promise.all([
    PlayEvent.findAll({
      attributes: [
        [perDay('startedAt'), 'day'],
        [fn('count', col('id')), 'count'],
      ],
      where: played,
      group: [perDay('startedAt')],
      raw: true,
    }),
    Message.findAll({
      attributes: [
        [perDay('created_at'), 'day'],
        [fn('count', col('id')), 'count'],
      ],
      where: sent,
      group: [perDay('created_at')],
      raw: true,
    }),
    Message.findAll({
      attributes: ['platform', [fn('count', col('id')), 'count']],
      where: { ...sent, createdAt: { [Op.gte]: today, [Op.lt]: end } },
      group: ['platform'],
    }),
    PlayEvent.count({ where: { ...played, endReason: 'completed' } }),
    PlayEvent.findAll({
      attributes: ['songRefId', [fn('count', col('id')), 'plays']],
      where: played,
      group: ['songRefId'],
      order: [
        [fn('count', col('id')), 'DESC'],
        ['songRefId', 'ASC'],
      ],
      limit: 5,
    }),
  ]);
  const songs = await Song.findAll({
    attributes: ['id', 'name', 'artistNames'],
    where: { id: top.map((row) => row.songRefId) },
  });
  type Rows = { day: Date; count: string }[];
  return {
    playsByDay: fillDays(plays as unknown as Rows, days, end),
    messagesByDay: fillDays(messages as unknown as Rows, days, end),
    messagesByPlatform: platforms.map((row) => ({
      platform: row.platform,
      count: Number(row.get('count')),
    })),
    completed,
    topTracks: top.map((row) => {
      const song = songs.find((item) => item.id === row.songRefId);
      return { name: song?.name, artist: song?.artistNames, plays: Number(row.get('plays')) };
    }),
  };
}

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
        trends(chartStart, end, today, days),
        getActivation(new Date(now - range * DAY_MS), end),
        getListeningQuality(chartStart, end),
        getRoomAnalytics(chartStart, end),
        canSeeCrashes ? getReleaseHealth(end) : null,
      ]).then(([stats, activation, listeningQuality, rooms, releases]) => ({
        ...stats,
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
    Message.count({
      where: { type: { [Op.ne]: 'call' }, createdAt: { [Op.gte]: dayStart, [Op.lt]: end } },
    }),
    canSeeCrashes
      ? AppCrashReport.count({
          where: {
            ...crashReportWhere,
            [Op.and]: [where(literal(crashTime), { [Op.gte]: weekAgo, [Op.lt]: end })],
          },
        })
      : 0,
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
