import { useUser } from '@/context/UserContext';
import type { DeviceSession } from '@/lib/sessions';
import type Feather from '@expo/vector-icons/Feather';
import type { AxiosInstance } from 'axios';
import { useCallback } from 'react';

/**
 * The admin portal's side of /api/admin. The server checks every permission itself; the app
 * only uses the list in the profile to hide what can't be used.
 */
export type AdminPermission =
  | 'dashboard.view'
  | 'users.view'
  | 'users.view_private'
  | 'users.suspend'
  | 'users.revoke_sessions'
  | 'users.edit'
  | 'users.delete'
  | 'activity.view'
  | 'audit.view'
  | 'app.crashes'
  | 'app.releases'
  | 'themes.manage'
  | 'billing.manage'
  | 'feedback.manage'
  | 'assistant.manage'
  | 'music.manage';

/** What the signed-in account may see in the portal, from its profile. */
export const useAdminAccess = () => {
  const { user } = useUser();
  const permissions = user?.adminPermissions;
  const can = useCallback(
    (permission: AdminPermission) => permissions?.includes(permission) ?? false,
    [permissions]
  );
  return { can, any: (permissions?.length ?? 0) > 0 };
};

export type FeatherIcon = keyof typeof Feather.glyphMap;

export interface DayCount {
  day: string;
  count: number;
}

export type AnalyticsRange = 7 | 30;

export interface ListeningBreakdown {
  platform: ActivityPlatform;
  source: 'direct' | 'queue' | 'recommendation' | 'resume' | null;
  plays: number;
  listeners: number;
  medianMinutes: number;
  quickSkips: number;
  errors: number;
}

export interface ReleaseHealth {
  version: string;
  start: string;
  end: string;
  reports: number;
  affected: number;
  listeners: number;
  affectedListeners: number;
  versionedListeners: number;
  groups: {
    signature: string;
    kind: string;
    reason: string | null;
    reports: number;
    affected: number;
  }[];
}

export interface CrashFilter {
  version?: string;
  signature?: string;
  start?: string;
  end?: string;
}

export interface AdminDashboard {
  users: {
    total: number;
    verified: number;
    suspended: number;
    newThisWeek: number;
    newThisMonth: number;
  };
  listening: {
    listenersToday: number;
    listenersThisWeek: number;
    playsToday: number;
    playsThisWeek: number;
  };
  messagesToday: number;
  crashesThisWeek: number;
  onlineNow: number;
  signupsByDay: DayCount[];
  listenersByDay: DayCount[];
  analytics?: {
    playsByDay?: DayCount[];
    messagesByDay?: DayCount[];
    messagesByPlatform?: { platform: ActivityPlatform | null; count: number }[];
    completed?: number;
    topTracks?: { name?: string; artist?: string; plays: number }[];
    activation: { signups: number; activated: number; eligibleToReturn: number; returned: number };
    listeningQuality: ListeningBreakdown[];
    rooms: { created: number; shared: number; repeatingGroups: number; live: number };
    releases: ReleaseHealth[] | null;
  };
}

export type ActivityPlatform = 'app' | 'web';
export type UserFilter =
  | 'pro'
  | 'all'
  | 'active'
  | 'suspended'
  | 'unverified'
  | 'two_factor'
  | 'new'
  | 'today'
  | 'online';

export interface AdminUserSummary {
  userid: number;
  name: string;
  username: string;
  /** Only with users.view_private. */
  email?: string;
  profilepic: string | null;
  verified: boolean;
  twoFactorEnabled: boolean;
  createdAt: string | null;
  lastLogin: string | null;
  signupMethod?: 'email' | 'google' | null;
  signupPlatform?: ActivityPlatform | null;
  lastActiveAt?: string | null;
  lastActivePlatform?: ActivityPlatform | null;
  suspended: boolean;
  role: 'owner' | null;
}

export interface AdminUsersPage {
  users: AdminUserSummary[];
  total: number;
  page: number;
  hasMore: boolean;
}

export interface AdminUserDetail {
  user: AdminUserSummary & {
    bio: string | null;
    suspension: { at: string; until: string | null; reason: string | null } | null;
    hasPassword: boolean;
    providers: string[];
    passkeys: number;
  };
  stats: {
    followers: number;
    following: number;
    playlists: number;
    likes: number;
    plays: number;
    playsThisWeek: number;
    lastPlayedAt: string | null;
    messagesSent: number;
    conversations: number;
  };
  plan: { code: string; mode?: 'test' | 'live'; name: string; expiresAt: string | null } | null;
  /** Null without users.view_private. */
  sessions: DeviceSession[] | null;
  /** False for your own account and the owner's: the server refuses actions on them. */
  canAct: boolean;
}

interface SongRef {
  id: string;
  name: string | null;
  artist: string | null;
}

export type ActivityItem =
  | { type: 'joined'; at: string }
  | {
      type: 'signed_in';
      at: string;
      method: string | null;
      device: string;
      detail: string | null;
      location?: string | null;
      ipAddress?: string | null;
    }
  | {
      type: 'played';
      at: string;
      song: SongRef | null;
      playedMs: number;
      durationMs: number | null;
      endReason: string;
      source: string;
      platform: string;
    }
  | { type: 'liked'; at: string; song: SongRef | null }
  | {
      type: 'crash';
      at: string;
      id: number;
      kind: string;
      reason: string | null;
      appVersion: string | null;
    }
  | {
      type: 'admin';
      at: string;
      action: string;
      reason: string | null;
      actor: { userid: number; name: string } | null;
    };

export interface ActivityPage {
  items: ActivityItem[];
  nextBefore: string | null;
}

export interface AuditEntry {
  id: number;
  at: string;
  action: string;
  reason: string | null;
  details: Record<string, unknown> | null;
  actor: { userid: number; name: string; username: string } | null;
  target: { userid: number | null; label: string | null };
}

export interface AuditPage {
  entries: AuditEntry[];
  nextBefore: number | null;
}

export interface CrashSummary {
  id: number;
  at: string;
  happenedAt: string | null;
  appVersion: string | null;
  kind: string;
  reason: string | null;
  description: string | null;
  message: string | null;
  user: { userid: number; name: string; username: string } | null;
}

export interface CrashPage {
  crashes: CrashSummary[];
  nextBefore: number | null;
}

export type CrashDetail = CrashSummary & { trace: string | null };

export type ProfileField = 'name' | 'username' | 'bio' | 'picture';

const messageOf = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback;

const run = async <T>(request: Promise<{ data: T }>, fallback: string): Promise<T> => {
  try {
    return (await request).data;
  } catch (error) {
    throw new Error(messageOf(error, fallback));
  }
};

const userPath = (userid: number) => `/api/admin/users/${userid}`;

export interface LivePerson {
  userid: number;
  name: string;
  profilepic: string | null;
  platforms: ActivityPlatform[];
  room: string | null;
  listening: boolean;
  track: string | null;
}
export interface LiveRoom {
  createdAt: number;
  count: number;
  members: number[];
  name: string | null;
  host: number | null;
  playing: boolean;
  track: string | null;
}
export type BugDetails = {
  recent?: string;
  playback?: string;
  display?: string;
  network?: string;
  device?: string;
};
export type FeedbackItem = {
  supportUserId?: number;
  contact?: { email: string } | null;
  details?: BugDetails | null;
  id: number;
  kind: 'idea' | 'bug';
  message: string;
  appVersion: string;
  createdAt: string;
  reviewed: boolean;
};
export interface AndroidRelease {
  id: number;
  version: string;
  createdAt: string;
  fileSize: number | null;
  critical: boolean;
  latest: boolean;
  managed: boolean;
}
export const adminApi = {
  releases: (api: AxiosInstance) =>
    run(
      api.get<{ releases: AndroidRelease[] }>('/api/admin/releases'),
      'Couldn’t load Android releases'
    ),
  deleteReleases: (api: AxiosInstance, ids: number[], reason: string) =>
    run(
      api.delete<{ deleted: number[]; failed: number[] }>('/api/admin/releases', {
        data: { ids, reason },
      }),
      'Couldn’t delete Android releases'
    ),
  feedback: (api: AxiosInstance, reviewed: boolean, before: number | null, priority = false) =>
    run(
      api.get<{ items: FeedbackItem[]; nextBefore: number | null }>('/api/admin/feedback', {
        params: { reviewed, before, priority },
      }),
      'Couldn’t load feedback'
    ),
  reviewFeedback: (api: AxiosInstance, id: number, reviewed: boolean) =>
    run(api.patch('/api/admin/feedback/' + id, { reviewed }), 'Couldn’t update feedback'),
  live: (api: AxiosInstance) =>
    run(
      api.get<{ people: LivePerson[]; rooms: LiveRoom[] }>('/api/admin/live'),
      'Couldn’t load live activity'
    ),
  dashboard: (api: AxiosInstance, days: AnalyticsRange) =>
    run(
      api.get<AdminDashboard>('/api/admin/dashboard', { params: { days } }),
      'Couldn’t load the dashboard'
    ),

  users: (
    api: AxiosInstance,
    params: { q: string; filter: UserFilter; platform: ActivityPlatform | null; page: number }
  ) => run(api.get<AdminUsersPage>('/api/admin/users', { params }), 'Couldn’t load users'),

  user: (api: AxiosInstance, userid: number) =>
    run(api.get<AdminUserDetail>(userPath(userid)), 'Couldn’t load this account'),

  activity: (api: AxiosInstance, userid: number, before: string | null) =>
    run(
      api.get<ActivityPage>(`${userPath(userid)}/activity`, {
        params: before ? { before } : undefined,
      }),
      'Couldn’t load activity'
    ),

  audit: (api: AxiosInstance, params: { before: number | null; userId?: number }) =>
    run(
      api.get<AuditPage>('/api/admin/audit', {
        params: { before: params.before ?? undefined, userId: params.userId },
      }),
      'Couldn’t load the audit log'
    ),

  crashes: (api: AxiosInstance, params: CrashFilter & { before: number | null; userId?: number }) =>
    run(
      api.get<CrashPage>('/api/admin/crashes', {
        params,
      }),
      'Couldn’t load crash reports'
    ),

  crash: (api: AxiosInstance, id: number) =>
    run(api.get<CrashDetail>(`/api/admin/crashes/${id}`), 'Couldn’t load this crash report'),

  suspend: (api: AxiosInstance, userid: number, body: { reason: string; until: string | null }) =>
    run(api.post(`${userPath(userid)}/suspend`, body), 'Couldn’t suspend this account'),

  unsuspend: (api: AxiosInstance, userid: number, reason: string) =>
    run(api.post(`${userPath(userid)}/unsuspend`, { reason }), 'Couldn’t lift the suspension'),

  signOutEverywhere: (api: AxiosInstance, userid: number, reason: string) =>
    run(
      api.delete<{ signedOut: number }>(`${userPath(userid)}/sessions`, { data: { reason } }),
      'Couldn’t sign this account out'
    ),

  signOutDevice: (api: AxiosInstance, userid: number, sessionId: string, reason: string) =>
    run(
      api.delete(`${userPath(userid)}/sessions/${encodeURIComponent(sessionId)}`, {
        data: { reason },
      }),
      'Couldn’t sign that device out'
    ),

  resetProfile: (api: AxiosInstance, userid: number, fields: ProfileField[], reason: string) =>
    run(
      api.post(`${userPath(userid)}/reset-profile`, { fields, reason }),
      'Couldn’t clear the profile'
    ),

  deleteUser: (api: AxiosInstance, userid: number, body: { reason: string; confirm: string }) =>
    run(api.delete(userPath(userid), { data: body }), 'Couldn’t delete this account'),
};

/** Query keys, so a change can refresh what it affects. */
export const adminKeys = {
  releases: ['admin', 'releases'] as const,
  feedback: ['admin', 'feedback'] as const,
  all: ['admin'] as const,
  dashboard: (days: AnalyticsRange) => ['admin', 'dashboard', days] as const,
  users: (q: string, filter: UserFilter, platform: ActivityPlatform | null) =>
    ['admin', 'users', q, filter, platform] as const,
  user: (userid: number) => ['admin', 'user', userid] as const,
  activity: (userid: number) => ['admin', 'activity', userid] as const,
  audit: (userId?: number) => ['admin', 'audit', userId ?? 'all'] as const,
  crashes: (userId?: number, filters?: CrashFilter) =>
    ['admin', 'crashes', userId ?? 'all', filters] as const,
  crash: (id: number) => ['admin', 'crash', id] as const,
};

const AUDIT_ACTIONS: Record<string, { label: string; icon: FeatherIcon }> = {
  'user.suspend': { label: 'Suspended', icon: 'slash' },
  'user.unsuspend': { label: 'Lifted suspension', icon: 'check-circle' },
  'user.revoke_sessions': { label: 'Signed out everywhere', icon: 'log-out' },
  'user.revoke_session': { label: 'Signed out a device', icon: 'smartphone' },
  'user.reset_profile': { label: 'Cleared profile', icon: 'edit-3' },
  'app.delete_releases': { label: 'Deleted Android releases', icon: 'trash-2' },
  'user.delete': { label: 'Deleted account', icon: 'trash-2' },
};

export const auditAction = (action: string) =>
  AUDIT_ACTIONS[action] ?? { label: action, icon: 'activity' as FeatherIcon };

const LOGIN_METHODS: Record<string, string> = {
  password: 'password',
  'password-2fa': 'password + 2FA',
  'backup-code': 'backup code',
  google: 'Google',
  passkey: 'passkey',
  'email-code': 'email code',
};

export const platformName = (platform?: ActivityPlatform | null) =>
  platform === 'app' ? 'Android app' : platform === 'web' ? 'Web' : 'Unknown platform';

export const signupLabel = ({ signupMethod, signupPlatform }: AdminUserSummary) => {
  if (!signupMethod && !signupPlatform) return 'Signup details unavailable';
  const method =
    signupMethod === 'google' ? 'Google' : signupMethod === 'email' ? 'Email' : 'Unknown method';
  return `${method} · ${platformName(signupPlatform)}`;
};

export const loginMethodName = (method: string | null | undefined) =>
  (method && LOGIN_METHODS[method]) || method || null;

const minutes = (ms: number) => {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/** One timeline row: what happened, in words. */
export const describeActivity = (
  item: ActivityItem
): { icon: FeatherIcon; title: string; detail: string | null; tone?: 'destructive' } => {
  switch (item.type) {
    case 'joined':
      return { icon: 'user-plus', title: 'Created their account', detail: null };
    case 'signed_in':
      return {
        icon: 'log-in',
        title: `Signed in${item.method ? ` with ${loginMethodName(item.method)}` : ''}`,
        detail: [item.device, item.detail].filter(Boolean).join(' · ') || null,
      };
    case 'played': {
      const song = item.song?.name ?? 'A song';
      const length = item.durationMs ? ` of ${minutes(item.durationMs)}` : '';
      return {
        icon: 'play-circle',
        title: `Played ${song}`,
        detail: [item.song?.artist, `${minutes(item.playedMs)}${length}`, item.source]
          .filter(Boolean)
          .join(' · '),
      };
    }
    case 'liked':
      return {
        icon: 'heart',
        title: `Liked ${item.song?.name ?? 'a song'}`,
        detail: item.song?.artist ?? null,
      };
    case 'crash':
      return {
        icon: 'alert-triangle',
        title: `App closed unexpectedly${item.reason ? ` (${item.reason})` : ''}`,
        detail: [item.kind, item.appVersion && `v${item.appVersion}`].filter(Boolean).join(' · '),
        tone: 'destructive',
      };
    case 'admin':
      return {
        icon: auditAction(item.action).icon,
        title: `${auditAction(item.action).label}${item.actor ? ` by ${item.actor.name}` : ''}`,
        detail: item.reason,
      };
  }
};

export const crashTitle = (crash: Pick<CrashSummary, 'kind' | 'reason'>) =>
  crash.kind === 'js'
    ? 'JavaScript error'
    : crash.reason
      ? `Closed: ${crash.reason}`
      : 'Closed unexpectedly';

export const formatDateTime = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '—';

export const formatTime = (value: string) =>
  new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export const formatDay = (value: string) => {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  });
};

/** "3h ago", "2d ago", then the date. */
export const formatAgo = (value: string | null | undefined) => {
  if (!value) return 'never';
  const diff = Date.now() - new Date(value).getTime();
  const minute = 60 * 1000;
  if (diff < minute) return 'just now';
  if (diff < 60 * minute) return `${Math.floor(diff / minute)}m ago`;
  if (diff < 24 * 60 * minute) return `${Math.floor(diff / (60 * minute))}h ago`;
  if (diff < 7 * 24 * 60 * minute) return `${Math.floor(diff / (24 * 60 * minute))}d ago`;
  return new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
