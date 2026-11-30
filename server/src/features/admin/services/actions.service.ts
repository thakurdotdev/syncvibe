import type { User } from '@/models';
import { auth } from '@/features/auth/auth';
import { removeUserAccount } from '@/features/auth/services/user.service';
import { isSuspended } from '@/features/auth/suspension';
import { generateUniqueUsername } from '@/features/auth/username';
import { userRoom } from '@/features/chat/chat.realtime';
import { disconnectSession, getIO, updateSocketProfile } from '@/utils/socket-emitter';
import { AdminError } from '../admin.errors';
import { isProtectedTarget } from '../admin.permissions';
import type { ProfileField } from '../admin.validation';
import { recordAdminAction } from './audit.service';
import { activeSessionsOf, findTargetUser } from './users.service';

/** Who is acting, and from where, for the audit log. */
export interface Actor {
  user: Express.User;
  ipAddress: string | null;
}

/** Loads the account an action is for, refusing your own and the owner's. */
const loadTarget = async (actor: Actor, userid: number): Promise<User> => {
  const target = await findTargetUser(userid);
  if (isProtectedTarget(actor.user, target)) {
    throw new AdminError('This account can’t be changed from the admin portal', 403);
  }
  return target;
};

/** Signs the account out everywhere and cuts its live connections. */
const signOutEverywhere = async (userid: number): Promise<number> => {
  const sessions = await activeSessionsOf(userid);
  const ctx = await auth.$context;
  await ctx.internalAdapter.deleteUserSessions(String(userid));
  getIO()?.in(userRoom(userid)).disconnectSockets(true);
  return sessions.length;
};

export const suspendUser = async (
  actor: Actor,
  userid: number,
  { reason, until }: { reason: string; until: Date | null }
) => {
  const target = await loadTarget(actor, userid);
  const previous = isSuspended(target)
    ? { until: target.suspendedUntil, reason: target.suspendReason }
    : null;

  await target.update({ suspendedAt: new Date(), suspendedUntil: until, suspendReason: reason });
  const signedOut = await signOutEverywhere(userid);

  await recordAdminAction({
    actorId: actor.user.userid,
    action: 'user.suspend',
    target,
    reason,
    details: { until, previous, signedOut },
    ipAddress: actor.ipAddress,
  });
  return { until };
};

export const unsuspendUser = async (actor: Actor, userid: number, reason: string) => {
  const target = await loadTarget(actor, userid);
  if (!isSuspended(target)) throw new AdminError('This account isn’t suspended', 409);
  const previous = { until: target.suspendedUntil, reason: target.suspendReason };

  await target.update({ suspendedAt: null, suspendedUntil: null, suspendReason: null });
  await recordAdminAction({
    actorId: actor.user.userid,
    action: 'user.unsuspend',
    target,
    reason,
    details: { previous },
    ipAddress: actor.ipAddress,
  });
};

export const revokeAllSessions = async (actor: Actor, userid: number, reason: string) => {
  const target = await loadTarget(actor, userid);
  const signedOut = await signOutEverywhere(userid);
  await recordAdminAction({
    actorId: actor.user.userid,
    action: 'user.revoke_sessions',
    target,
    reason,
    details: { signedOut },
    ipAddress: actor.ipAddress,
  });
  return { signedOut };
};

export const revokeOneSession = async (
  actor: Actor,
  userid: number,
  sessionId: string,
  reason: string
) => {
  const target = await loadTarget(actor, userid);
  const session = (await activeSessionsOf(userid)).find((s) => String(s.id) === sessionId);
  if (!session) throw new AdminError('That device is already signed out', 404);

  const ctx = await auth.$context;
  await ctx.internalAdapter.deleteSession(session.token);
  disconnectSession(String(session.id));
  await recordAdminAction({
    actorId: actor.user.userid,
    action: 'user.revoke_session',
    target,
    reason,
    details: { sessionId, userAgent: session.userAgent ?? null },
    ipAddress: actor.ipAddress,
  });
};

/**
 * Clears what someone shows to others. The name becomes their username, the username a new
 * `user<id>`. The old values are kept in the audit log.
 */
export const resetProfile = async (
  actor: Actor,
  userid: number,
  fields: ProfileField[],
  reason: string
) => {
  const target = await loadTarget(actor, userid);
  const before = {
    name: target.name,
    username: target.username,
    bio: target.bio,
    picture: target.profilepic,
  };

  const changes: Partial<Pick<User, 'name' | 'username' | 'bio' | 'profilepic'>> = {};
  if (fields.includes('username')) {
    changes.username = await generateUniqueUsername(`user${userid}`);
  }
  if (fields.includes('name')) changes.name = changes.username ?? target.username;
  if (fields.includes('bio')) changes.bio = null;
  if (fields.includes('picture')) changes.profilepic = null;

  await target.update(changes);
  updateSocketProfile(userid, {
    ...(changes.name !== undefined ? { name: changes.name } : {}),
    ...(changes.profilepic !== undefined ? { picture: null } : {}),
  });

  await recordAdminAction({
    actorId: actor.user.userid,
    action: 'user.reset_profile',
    target: { userid, name: before.name, username: before.username },
    reason,
    details: {
      fields,
      before: Object.fromEntries(fields.map((field) => [field, before[field]])),
    },
    ipAddress: actor.ipAddress,
  });
};

/**
 * Deletes the account the same way Delete account does. `confirm` must be its username, so a
 * mistaken tap on the wrong person can't do it.
 */
export const deleteUserAccount = async (
  actor: Actor,
  userid: number,
  { reason, confirm }: { reason: string; confirm: unknown }
) => {
  const target = await loadTarget(actor, userid);
  if (
    typeof confirm !== 'string' ||
    confirm.trim().replace(/^@/, '').toLowerCase() !== target.username.toLowerCase()
  ) {
    throw new AdminError('Type their username to confirm');
  }

  const label = { userid, name: target.name, username: target.username };
  await removeUserAccount(target);
  getIO()?.in(userRoom(userid)).disconnectSockets(true);

  await recordAdminAction({
    actorId: actor.user.userid,
    action: 'user.delete',
    target: label,
    reason,
    details: { createdAt: target.createdAt },
    ipAddress: actor.ipAddress,
  });
};
