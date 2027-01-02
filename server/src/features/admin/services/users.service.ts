import { Op, literal, where, type Order, type WhereOptions } from 'sequelize';
import {
  ConversationMember,
  Follower,
  Message,
  PlayEvent,
  Playlist,
  SongLike,
  User,
} from '@/models';
import { billing } from '@/models/payment/billing.model';
import { activeProJoin } from '@/features/payment/services/active-pro';
import { getIO } from '@/utils/socket-emitter';
import { onlinePeople } from '../live.logic';
import { auth } from '@/features/auth/auth';
import { toDeviceSession } from '@/features/auth/device';
import { isSuspended } from '@/features/auth/suspension';
import { getUserEntitlement } from '@/services/entitlement.service';
import { likeContains } from '@/utils/helpers';
import { AdminError } from '../admin.errors';
import { isProtectedTarget, roleOf, type AdminRole } from '../admin.permissions';
import type { ActivityPlatform } from '@/features/auth/device';
import {
  activityAt,
  activityAttribute,
  activityPlatformFilter,
  type UserActivity,
} from './user-activity.query';
import type { UserFilter } from '../admin.validation';

const DAY_MS = 24 * 60 * 60 * 1000;

const LIST_ATTRIBUTES = [
  'userid',
  'name',
  'username',
  'email',
  'profilepic',
  'verified',
  'twoFactorEnabled',
  'createdAt',
  'lastLogin',
  'suspendedAt',
  'suspendedUntil',
  'suspendReason',
] as const;

export interface AdminUserSummary {
  userid: number;
  name: string;
  username: string;
  /** Only with `users.view_private`. */
  email?: string;
  profilepic: string | null;
  verified: boolean;
  twoFactorEnabled: boolean;
  createdAt: Date | null;
  lastLogin: Date | null;
  signupMethod: 'email' | 'google' | null;
  signupPlatform: ActivityPlatform | null;
  lastActiveAt: string | null;
  lastActivePlatform: ActivityPlatform | null;
  suspended: boolean;
  role: AdminRole | null;
}

const ANALYTICS_ATTRIBUTES = [
  [literal('"User"."signupMethod"'), 'signupMethod'],
  [literal('"User"."signupPlatform"'), 'signupPlatform'],
  [activityAttribute, 'activity'],
] satisfies [ReturnType<typeof literal>, string][];

const toSummary = (user: User, includePrivate: boolean): AdminUserSummary => ({
  userid: user.userid,
  name: user.name,
  username: user.username,
  ...(includePrivate ? { email: user.email } : {}),
  profilepic: user.profilepic,
  verified: user.verified,
  twoFactorEnabled: user.twoFactorEnabled,
  createdAt: user.createdAt,
  lastLogin: user.lastLogin,
  signupMethod: user.get('signupMethod') as AdminUserSummary['signupMethod'],
  signupPlatform: user.get('signupPlatform') as ActivityPlatform | null,
  lastActiveAt: (user.get('activity') as UserActivity | null)?.at ?? null,
  lastActivePlatform: (user.get('activity') as UserActivity | null)?.platform ?? null,
  suspended: isSuspended(user),
  role: roleOf(user),
});

const filterWhere = (filter: UserFilter, now: Date): WhereOptions => {
  switch (filter) {
    case 'active':
      return where(activityAt, Op.gte, new Date(now.getTime() - 7 * DAY_MS));
    case 'suspended':
      return {
        suspendedAt: { [Op.ne]: null },
        [Op.or]: [{ suspendedUntil: null }, { suspendedUntil: { [Op.gt]: now } }],
      };
    case 'unverified':
      return { verified: false };
    case 'two_factor':
      return { twoFactorEnabled: true };
    case 'online': {
      const sockets = getIO()?.sockets.sockets.values() ?? [];
      return {
        userid: {
          [Op.in]: Array.from(
            onlinePeople(Array.from(sockets, (socket) => socket.data.identity)).keys()
          ),
        },
      };
    }
    case 'today':
      return { createdAt: { [Op.gte]: new Date(now.toISOString().slice(0, 10)), [Op.lt]: now } };
    case 'new':
      return { createdAt: { [Op.gte]: new Date(now.getTime() - 7 * DAY_MS) } };
    default:
      return {};
  }
};

/** Search by name or username, by email with `users.view_private`, or by id. Newest first. */
export const listUsers = async ({
  q,
  filter,
  platform,
  page,
  limit,
  includePrivate,
}: {
  q: string;
  filter: UserFilter;
  platform: ActivityPlatform | null;
  page: number;
  limit: number;
  includePrivate: boolean;
}) => {
  const match = likeContains(q);
  const search: WhereOptions[] = q
    ? [
        { name: { [Op.iLike]: match } },
        { username: { [Op.iLike]: match } },
        ...(includePrivate ? [{ email: { [Op.iLike]: match } }] : []),
        ...(/^\d+$/.test(q) && Number.isSafeInteger(Number(q)) ? [{ userid: Number(q) }] : []),
      ]
    : [];

  const order: Order = [
    ['createdAt', 'DESC NULLS LAST'],
    ['userid', 'DESC'],
  ];
  if (filter === 'active' || platform) order.unshift([activityAt, 'DESC NULLS LAST']);

  const { rows, count } = await User.findAndCountAll({
    include: filter === 'pro' ? [activeProJoin((await billing()).mode)] : undefined,
    attributes: [...LIST_ATTRIBUTES, ...ANALYTICS_ATTRIBUTES],
    where: {
      [Op.and]: [
        { isDeleted: false },
        filterWhere(filter, new Date()),
        ...(platform ? [where(activityPlatformFilter, platform)] : []),
        ...(search.length ? [{ [Op.or]: search }] : []),
      ],
    },
    order,
    limit,
    offset: (page - 1) * limit,
  });

  return {
    users: rows.map((user) => toSummary(user, false)),
    total: count,
    page,
    hasMore: page * limit < count,
  };
};

export const findTargetUser = async (userid: number): Promise<User> => {
  const user = await User.findOne({ where: { userid, isDeleted: false } });
  if (!user) throw new AdminError('That account no longer exists', 404);
  return user;
};

/** Signed-in devices that have not expired, most recently active first. */
export const activeSessionsOf = async (userid: number) => {
  const ctx = await auth.$context;
  const now = Date.now();
  return (await ctx.internalAdapter.listSessions(String(userid)))
    .filter((session) => new Date(session.expiresAt).getTime() > now)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
};

const signInMethodsOf = async (userid: number) => {
  const ctx = await auth.$context;
  const [accounts, passkeys] = await Promise.all([
    ctx.internalAdapter.findAccounts(String(userid)),
    ctx.adapter.count({ model: 'passkey', where: [{ field: 'userId', value: String(userid) }] }),
  ]);
  const providers = [...new Set(accounts.map((account) => account.providerId))];
  return { hasPassword: providers.includes('credential'), providers, passkeys };
};

const statsOf = async (userid: number) => {
  const weekAgo = new Date(Date.now() - 7 * DAY_MS);
  const [
    followers,
    following,
    playlists,
    likes,
    plays,
    playsThisWeek,
    messagesSent,
    conversations,
  ] = await Promise.all([
    Follower.count({ where: { followid: userid } }),
    Follower.count({ where: { followerid: userid } }),
    Playlist.count({ where: { userId: userid } }),
    SongLike.count({ where: { userId: userid } }),
    PlayEvent.count({ where: { userId: userid } }),
    PlayEvent.count({ where: { userId: userid, startedAt: { [Op.gte]: weekAgo } } }),
    Message.count({ where: { senderId: userid, type: { [Op.ne]: 'call' } } }),
    ConversationMember.count({ where: { userId: userid } }),
  ]);
  return {
    followers,
    following,
    playlists,
    likes,
    plays,
    playsThisWeek,
    lastPlayedAt: null,
    messagesSent,
    conversations,
  };
};

const planOf = async (userid: number) => {
  const entitlement = await getUserEntitlement(userid);
  const plan = (entitlement as unknown as { plan?: { code: string; name: string } } | null)?.plan;
  return plan && entitlement
    ? {
        code: plan.code,
        name: plan.name,
        mode: entitlement.status === 'LIVE_ACTIVE' ? 'live' : 'test',
        expiresAt: entitlement.expiresAt,
      }
    : null;
};

/**
 * Everything the portal shows about one account. Message content is never included: only how
 * many messages and conversations there are.
 */
export const getUserDetail = async (
  viewer: Express.User,
  userid: number,
  includePrivate: boolean
) => {
  const user = await User.findOne({
    where: { userid, isDeleted: false },
    attributes: [...LIST_ATTRIBUTES, 'bio', ...ANALYTICS_ATTRIBUTES],
  });
  if (!user) throw new AdminError('That account no longer exists', 404);
  const [stats, plan, signIn, sessions] = await Promise.all([
    statsOf(userid),
    planOf(userid),
    signInMethodsOf(userid),
    includePrivate ? activeSessionsOf(userid) : Promise.resolve(null),
  ]);

  const suspended = isSuspended(user);
  return {
    user: {
      ...toSummary(user, includePrivate),
      bio: user.bio,
      suspension: suspended
        ? { at: user.suspendedAt, until: user.suspendedUntil, reason: user.suspendReason }
        : null,
      ...signIn,
    },
    stats,
    plan,
    sessions:
      sessions?.map((session) => ({
        ...toDeviceSession(session),
        ipAddress: null,
        location: null,
      })) ?? null,
    /** False for your own account and the owner's; the server refuses actions on them too. */
    canAct: !isProtectedTarget(viewer, user),
  };
};
