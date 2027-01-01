import { listReleases, removeReleases } from './services/releases.service';
import { listFeedback, submitFeedback, reviewFeedback } from './services/feedback.service';
import { getLive } from './services/live.service';
import type { Request, Response } from 'express';
import { getClientIp } from '@/utils/helpers';
import { AdminError } from './admin.errors';
import { hasPermission, permissionsOf, roleOf } from './admin.permissions';
import {
  parseReleaseDeletion,
  parseBefore,
  parseFeedback,
  parseBeforeId,
  parseProfileFields,
  parseReason,
  parseSuspension,
  parseUserId,
  parseUserListQuery,
} from './admin.validation';
import {
  deleteUserAccount,
  resetProfile,
  revokeAllSessions,
  revokeOneSession,
  suspendUser,
  unsuspendUser,
  type Actor,
} from './services/actions.service';
import { getUserActivity } from './services/activity.service';
import { listAuditLog } from './services/audit.service';
import { getCrash, listCrashes } from './services/crashes.service';
import { getDashboard } from './services/dashboard.service';
import { getUserDetail, listUsers } from './services/users.service';

type Handler = (req: Request, res: Response) => Promise<void>;

/** Answers an AdminError with its own status and message, anything else with a 500. */
const handle =
  (failure: string, handler: Handler): Handler =>
  async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      if (error instanceof AdminError) {
        res.status(error.statusCode).json({ message: error.message });
        return;
      }
      console.error(`[admin] ${failure}:`, error);
      res.status(500).json({ message: failure });
    }
  };

const actorOf = (req: Request): Actor => ({ user: req.user!, ipAddress: getClientIp(req) || null });
const canSeePrivate = (req: Request) => hasPermission(req.user, 'users.view_private');

/** What the signed-in account may do here. Open to everyone signed in: most get nothing. */
export const getAdminMe = handle('Couldn’t load your admin access', async (req, res) => {
  res.json({ role: roleOf(req.user), permissions: permissionsOf(req.user) });
});

export const getDashboardStats = handle('Couldn’t load the dashboard', async (req, res) => {
  const range = req.query.days === '7' ? 7 : req.query.days === '30' ? 30 : undefined;
  res.json(await getDashboard(range, hasPermission(req.user, 'app.crashes')));
});

export const getUsers = handle('Couldn’t load users', async (req, res) => {
  const query = parseUserListQuery(req.query);
  if (query.filter === 'online' && !hasPermission(req.user, 'dashboard.view'))
    throw new AdminError('Live activity unavailable', 403);
  res.json(await listUsers({ ...query, includePrivate: canSeePrivate(req) }));
});

export const getUser = handle('Couldn’t load this account', async (req, res) => {
  res.json(await getUserDetail(req.user!, parseUserId(req.params.id), canSeePrivate(req)));
});

export const getActivity = handle('Couldn’t load activity', async (req, res) => {
  res.json(
    await getUserActivity(parseUserId(req.params.id), parseBefore(req.query.before), {
      crashes: hasPermission(req.user, 'app.crashes'),
      audit: hasPermission(req.user, 'audit.view'),
    })
  );
});

export const postSuspend = handle('Couldn’t suspend this account', async (req, res) => {
  const result = await suspendUser(
    actorOf(req),
    parseUserId(req.params.id),
    parseSuspension(req.body)
  );
  res.json({ success: true, ...result });
});

export const postUnsuspend = handle('Couldn’t lift the suspension', async (req, res) => {
  await unsuspendUser(actorOf(req), parseUserId(req.params.id), parseReason(req.body?.reason));
  res.json({ success: true });
});

export const deleteSessions = handle('Couldn’t sign this account out', async (req, res) => {
  const result = await revokeAllSessions(
    actorOf(req),
    parseUserId(req.params.id),
    parseReason(req.body?.reason)
  );
  res.json({ success: true, ...result });
});

export const deleteSession = handle('Couldn’t sign that device out', async (req, res) => {
  await revokeOneSession(
    actorOf(req),
    parseUserId(req.params.id),
    String(req.params.sessionId),
    parseReason(req.body?.reason)
  );
  res.json({ success: true });
});

export const postResetProfile = handle('Couldn’t clear the profile', async (req, res) => {
  await resetProfile(
    actorOf(req),
    parseUserId(req.params.id),
    parseProfileFields(req.body?.fields),
    parseReason(req.body?.reason)
  );
  res.json({ success: true });
});

export const deleteUser = handle('Couldn’t delete this account', async (req, res) => {
  await deleteUserAccount(actorOf(req), parseUserId(req.params.id), {
    reason: parseReason(req.body?.reason),
    confirm: req.body?.confirm,
  });
  res.json({ success: true });
});

export const getAuditLog = handle('Couldn’t load the audit log', async (req, res) => {
  const targetUserId = req.query.userId ? parseUserId(req.query.userId) : undefined;
  res.json(await listAuditLog({ beforeId: parseBeforeId(req.query.before), targetUserId }));
});

export const getCrashes = handle('Couldn’t load crash reports', async (req, res) => {
  const userId = req.query.userId ? parseUserId(req.query.userId) : undefined;
  const { version, signature } = req.query;
  const start = parseBefore(req.query.start);
  const end = parseBefore(req.query.end);
  if (version !== undefined && (typeof version !== 'string' || !version || version.length > 50)) {
    throw new AdminError('Invalid app version');
  }
  if (
    signature !== undefined &&
    (typeof signature !== 'string' || !/^[a-f0-9]{32}$/.test(signature))
  ) {
    throw new AdminError('Invalid crash group');
  }
  if (
    (req.query.start !== undefined || req.query.end !== undefined) &&
    (!start || !end || end <= start || end.getTime() - start.getTime() > 7 * 86400000)
  ) {
    throw new AdminError('Invalid release window');
  }
  res.json(
    await listCrashes({
      beforeId: parseBeforeId(req.query.before),
      userId,
      version,
      signature,
      start,
      end,
    })
  );
});

export const getCrashDetail = handle('Couldn’t load this crash report', async (req, res) => {
  const id = parseBeforeId(req.params.id);
  if (!id) throw new AdminError('That crash report no longer exists', 404);
  res.json(await getCrash(id));
});

export const getLiveStats = handle('Couldn’t load live activity', async (req, res) => {
  res.json(await getLive(req.user!.userid));
});

export const postFeedback: Handler = async (req, res) => {
  try {
    await submitFeedback(
      parseFeedback(req.body),
      req.body.priority === true ? req.user!.userid : null
    );
    res.sendStatus(201);
  } catch (error) {
    // Database exceptions can include the submitted text.
    if (error instanceof AdminError) res.status(400).json({ message: error.message });
    else res.status(500).json({ message: 'Couldn’t send feedback' });
  }
};

export const getFeedback = handle('Couldn’t load feedback', async (req, res) => {
  res.json(
    await listFeedback(
      req.query.reviewed === 'true',
      parseBeforeId(req.query.before),
      req.query.priority === 'true',
      hasPermission(req.user, 'users.view_private')
    )
  );
});

export const patchFeedback = handle('Couldn’t update feedback', async (req, res) => {
  const id = parseBeforeId(req.params.id);
  if (!id || typeof req.body?.reviewed !== 'boolean')
    throw new AdminError('Invalid feedback update');
  await reviewFeedback(id, req.body.reviewed);
  res.sendStatus(204);
});

export const getReleases = handle('Couldn’t load Android releases', async (_req, res) => {
  res.json({ releases: await listReleases() });
});
export const deleteReleases = handle('Couldn’t delete Android releases', async (req, res) => {
  res.json(await removeReleases(actorOf(req), parseReleaseDeletion(req.body)));
});
