import { UAParser } from 'ua-parser-js';

/** How a sign-in is described to people: on the Security page and in the admin portal. */

type SessionKind = 'app' | 'browser' | 'unknown';

export interface DeviceSession {
  id: string;
  kind: SessionKind;
  /** e.g. "Galaxy M06", "Chrome on Windows". */
  name: string;
  /** e.g. "SyncVibe 1.6.4 · Android 16", "Android 16". */
  detail: string | null;
  mobile: boolean;
  ipAddress: string | null;
  /** City, region and country from Cloudflare when this session signed in. */
  location: string | null;
  /** password, password-2fa, backup-code, google, passkey or email-code. Null for older sessions. */
  loginMethod: string | null;
  createdAt: string;
  /** Moves forward at most once a day, when Better Auth extends the session. */
  lastActiveAt: string;
  isCurrent: boolean;
}

// Sent by the app's auth client: "SyncVibe/<version> (<OS> <version>; <device>)".
const APP_AGENT = /^SyncVibe\/(\S+) \(([^;)]+);\s*([^)]+)\)/;
// App sessions from before the app sent its own User-Agent carry the HTTP library's.
const OLD_APP_AGENT = /okhttp|Dalvik|CFNetwork|Expo/i;

export type ActivityPlatform = 'app' | 'web';

export const activityPlatform = (agent: string | null | undefined): ActivityPlatform | null => {
  if (!agent) return null;
  if (APP_AGENT.test(agent) || OLD_APP_AGENT.test(agent)) return 'app';
  return new UAParser(agent).getBrowser().name ? 'web' : null;
};

export const describeDevice = (userAgent: string | null | undefined) => {
  if (!userAgent)
    return { kind: 'unknown' as const, name: 'Unknown device', detail: null, mobile: false };

  const app = APP_AGENT.exec(userAgent);
  if (app) {
    return {
      kind: 'app' as const,
      name: app[3]!.trim(),
      detail: `SyncVibe ${app[1]} · ${app[2]}`,
      mobile: true,
    };
  }
  if (OLD_APP_AGENT.test(userAgent)) {
    return { kind: 'app' as const, name: 'SyncVibe app', detail: null, mobile: true };
  }

  const { browser, os, device } = new UAParser(userAgent).getResult();
  const osName = [os.name, os.version].filter(Boolean).join(' ') || null;
  return {
    kind: 'browser' as const,
    name: [browser.name || 'Browser', os.name && `on ${os.name}`].filter(Boolean).join(' '),
    detail: osName,
    mobile: device.type === 'mobile' || device.type === 'tablet',
  };
};

export const firstIp = (ip: string | null | undefined) => ip?.split(',')[0]?.trim() || null;

/** A Better Auth session row, with the columns we added to it. */
export interface SessionRow {
  id: string | number;
  userAgent?: string | null;
  ipAddress?: string | null;
  location?: string | null;
  loginMethod?: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export const toDeviceSession = (session: SessionRow, currentSessionId?: string): DeviceSession => ({
  id: String(session.id),
  ...describeDevice(session.userAgent),
  ipAddress: firstIp(session.ipAddress),
  location: session.location ?? null,
  loginMethod: session.loginMethod ?? null,
  createdAt: new Date(session.createdAt).toISOString(),
  lastActiveAt: new Date(session.updatedAt).toISOString(),
  isCurrent: String(session.id) === currentSessionId,
});
