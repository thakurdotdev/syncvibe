import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';
import { Op } from 'sequelize';
import { LoginLog, User } from '@/models/index';
import { activityPlatform, describeDevice, firstIp, type SessionRow } from './device';

/** How a session signed in, by the Better Auth route that created it. Stored on the session. */
const LOGIN_METHOD_BY_PATH: Record<string, string> = {
  '/sign-in/email': 'password',
  '/sign-in/social': 'google',
  '/callback/:id': 'google',
  '/passkey/verify-authentication': 'passkey',
  '/two-factor/verify-totp': 'password-2fa',
  '/two-factor/verify-backup-code': 'backup-code',
  '/email-otp/verify-email': 'email-code',
};

export const loginMethodForPath = (path: string | undefined): string | null =>
  (path && LOGIN_METHOD_BY_PATH[path]) || null;

const clip = (value: string | null | undefined, max: number) => value?.slice(0, max) || null;

/**
 * Records successful sign-ins: users.lastLogin, and a row in `loginlogs` that outlives the
 * session (the admin portal's sign-in history). Registered after the two-factor plugin, so a
 * sign-in that still waits for its second factor has no session yet and is not counted.
 */
export const loginActivity = () =>
  ({
    id: 'login-activity',
    hooks: {
      after: [
        {
          matcher: (ctx) => Boolean(ctx.path && ctx.path in LOGIN_METHOD_BY_PATH),
          handler: createAuthMiddleware(async (ctx) => {
            const newSession = ctx.context.newSession;
            if (!newSession) return;
            const userid = Number(newSession.user.id);
            const session = newSession.session as SessionRow;
            const device = describeDevice(session.userAgent);
            const at = new Date();
            await Promise.all([
              User.update(
                { lastLogin: at },
                {
                  where: { userid, [Op.or]: [{ lastLogin: null }, { lastLogin: { [Op.lt]: at } }] },
                }
              ),
              LoginLog.create({
                userid,
                createdAt: at,
                platform: activityPlatform(session.userAgent),
                loginType: clip(session.loginMethod ?? loginMethodForPath(ctx.path), 20),
                ipaddress: clip(firstIp(session.ipAddress), 100),
                // The table's columns predate the app; they hold the device's name and details.
                browser: clip(device.name, 100) ?? 'Unknown device',
                os: clip(device.detail, 100) ?? '',
                location: clip(session.location, 200),
              }),
            ]).catch((error) => console.error('Failed to record sign-in:', error));
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
