import type { Request, Response } from 'express';
import { disconnectSession } from '@/utils/socket-emitter';
import { auth } from './auth';
import { toDeviceSession, type DeviceSession } from './device';

/**
 * Signed-in devices for the Security page. Better Auth's own /list-sessions only answers for
 * sessions under a day old (its "fresh session" rule) and returns every session's token, which is
 * that device's credential. These routes return descriptions keyed by session id instead, and
 * look the token up on the server when a session is revoked.
 */

const userSessions = async (req: Request) => {
  const ctx = await auth.$context;
  const now = Date.now();
  const sessions = await ctx.internalAdapter.listSessions(String(req.user!.userid));
  return sessions.filter((session) => new Date(session.expiresAt).getTime() > now);
};

export const listDeviceSessions = async (req: Request, res: Response): Promise<void> => {
  try {
    const sessions: DeviceSession[] = (await userSessions(req)).map((session) =>
      toDeviceSession(session, req.sessionId)
    );
    sessions.sort(
      (a, b) =>
        Number(b.isCurrent) - Number(a.isCurrent) || b.lastActiveAt.localeCompare(a.lastActiveAt)
    );
    res.status(200).json({ sessions });
  } catch (error) {
    console.error('Error listing sessions:', error);
    res.status(500).json({ message: 'Failed to load your signed-in devices' });
  }
};

/** Signs out one other device. The current one signs out through the normal log-out flow. */
export const revokeDeviceSession = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    if (id === req.sessionId) {
      res.status(400).json({ message: 'Use Log out to sign out of this device' });
      return;
    }

    const session = (await userSessions(req)).find((s) => String(s.id) === id);
    if (!session) {
      res.status(404).json({ message: 'That device is already signed out' });
      return;
    }

    const ctx = await auth.$context;
    await ctx.internalAdapter.deleteSession(session.token);
    disconnectSession(String(session.id));
    res.status(200).json({ success: true });
  } catch (error) {
    console.error('Error revoking session:', error);
    res.status(500).json({ message: 'Failed to sign out that device' });
  }
};

/** Signs out every device except the one making the request. */
export const revokeOtherDeviceSessions = async (req: Request, res: Response): Promise<void> => {
  try {
    const ctx = await auth.$context;
    const others = (await userSessions(req)).filter((s) => String(s.id) !== req.sessionId);
    await Promise.all(others.map((s) => ctx.internalAdapter.deleteSession(s.token)));
    others.forEach((s) => disconnectSession(String(s.id)));
    res.status(200).json({ success: true, revoked: others.length });
  } catch (error) {
    console.error('Error revoking other sessions:', error);
    res.status(500).json({ message: 'Failed to sign out your other devices' });
  }
};
