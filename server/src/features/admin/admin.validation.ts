import { AdminError } from './admin.errors';

/** Checks on what the admin routes are sent. No database here, so they are unit tested. */

const MIN_REASON = 3;
const MAX_REASON = 500;
const MAX_QUERY = 100;
/** A suspension with an end date ends at least this far ahead, and at most this far. */
const MIN_SUSPENSION_MS = 60 * 1000;
const MAX_SUSPENSION_MS = 5 * 365 * 24 * 60 * 60 * 1000;

export const USER_FILTERS = [
  'pro',
  'all',
  'active',
  'suspended',
  'unverified',
  'two_factor',
  'new',
  'today',
  'online',
] as const;
export type UserFilter = (typeof USER_FILTERS)[number];

export const PROFILE_FIELDS = ['name', 'username', 'bio', 'picture'] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/** Every action from the portal says why, and the reason is kept in the audit log. */
export const parseReason = (value: unknown): string => {
  const reason = typeof value === 'string' ? value.trim() : '';
  if (reason.length < MIN_REASON) throw new AdminError('Give a reason of a few words');
  if (reason.length > MAX_REASON) {
    throw new AdminError(`Keep the reason under ${MAX_REASON} characters`);
  }
  return reason;
};

export const parseUserId = (value: unknown): number => {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new AdminError('Unknown user', 404);
  return id;
};

/** `until` is an ISO date, or null for a suspension that lasts until it is lifted. */
export const parseSuspension = (
  body: { reason?: unknown; until?: unknown } | undefined,
  now: Date = new Date()
): { reason: string; until: Date | null } => {
  const reason = parseReason(body?.reason);
  if (body?.until === null || body?.until === undefined || body.until === '') {
    return { reason, until: null };
  }
  const until = typeof body.until === 'string' ? new Date(body.until) : new Date(NaN);
  if (Number.isNaN(until.getTime())) throw new AdminError('That end date is not a date');
  const ahead = until.getTime() - now.getTime();
  if (ahead < MIN_SUSPENSION_MS) throw new AdminError('The end date must be in the future');
  if (ahead > MAX_SUSPENSION_MS) {
    throw new AdminError('Suspend for at most 5 years, or until you lift it');
  }
  return { reason, until };
};

export const parseProfileFields = (value: unknown): ProfileField[] => {
  const list = Array.isArray(value) ? value : [];
  const fields = PROFILE_FIELDS.filter((field) => list.includes(field));
  if (fields.length === 0) throw new AdminError('Choose what to clear');
  if (fields.length !== new Set(list).size) throw new AdminError('Unknown profile field');
  return fields;
};

export const parseUserListQuery = (query: Record<string, unknown>) => {
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, MAX_QUERY) : '';
  const filter: UserFilter = isOneOf(USER_FILTERS, query.filter) ? query.filter : 'all';
  const pageNumber = Math.floor(Number(query.page));
  const page = Number.isSafeInteger(pageNumber) ? Math.max(1, pageNumber) : 1;
  const limit = Math.min(50, Math.max(1, Math.floor(Number(query.limit)) || 30));
  const platform = isOneOf(['app', 'web'] as const, query.platform) ? query.platform : null;
  return { q, filter, platform, page, limit };
};

/** A cursor for lists that go back in time. */
export const parseBefore = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** A cursor for lists ordered by id, newest first. */
export const parseBeforeId = (value: unknown): number | null => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export function parseFeedback(body: unknown) {
  if (!body || typeof body !== 'object') throw new AdminError('Missing feedback');
  const { kind, message, appVersion } = body as Record<string, unknown>;
  if (kind !== 'idea' && kind !== 'bug') throw new AdminError('Choose a feedback type');
  if (
    typeof message !== 'string' ||
    !message.trim() ||
    message.length > 2000 ||
    message.includes('\0')
  )
    throw new AdminError('Write a message of up to 2,000 characters');
  if (
    typeof appVersion !== 'string' ||
    appVersion.length > 32 ||
    !/^\d+\.\d+\.\d+$/.test(appVersion)
  )
    throw new AdminError('Invalid app version');
  const base = { kind, message: message.trim(), appVersion };
  const { details } = body as Record<string, unknown>;
  if (kind === 'idea' || details == null) return base;
  if (typeof details !== 'object' || Array.isArray(details))
    throw new AdminError('Invalid bug details');
  const fields = details as Record<string, unknown>;
  const clean: Record<string, string> = {};
  for (const [name, limit] of Object.entries({
    recent: 100,
    playback: 100,
    display: 100,
    device: 200,
    network: 32,
  })) {
    const value = fields[name];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > limit || value.includes('\0'))
      throw new AdminError('Invalid bug details');
    if (value.trim()) clean[name] = value.trim();
  }
  return Object.keys(clean).length ? { ...base, details: clean } : base;
}

// A single R2 DeleteObjects request accepts up to 1,000 keys.
export const parseReleaseDeletion = (body: { ids?: unknown; reason?: unknown } | undefined) => {
  const ids = body?.ids;
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 1000 ||
    ids.some((id) => !Number.isSafeInteger(id) || id <= 0 || id > 2147483647) ||
    new Set(ids).size !== ids.length
  )
    throw new AdminError('Choose between 1 and 1,000 distinct releases.');
  const reason = parseReason(body?.reason);
  if (reason.includes('\0')) throw new AdminError('Invalid reason');
  return { ids: ids as number[], reason };
};
