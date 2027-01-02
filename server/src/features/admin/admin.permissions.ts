/**
 * Who may do what in the admin portal. The server checks these on every admin route
 * (`requirePermission`); the app only uses the list it is sent to hide what can't be used.
 */
export const PERMISSIONS = [
  'dashboard.view',
  'users.view',
  /** Email address, signed-in devices, IP addresses and locations. */
  'users.view_private',
  'users.suspend',
  'users.revoke_sessions',
  /** Clearing someone's name, bio or picture. */
  'users.edit',
  'users.delete',
  'activity.view',
  'audit.view',
  'app.crashes',
  'app.releases',
  /** Filling and rebuilding the song catalog, which changes what everyone hears. */
  'music.manage',
  'assistant.manage',
  'feedback.manage',
  'themes.manage',
  'billing.manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** One role for now: the owner, who holds every permission. */
const ROLES = {
  owner: PERMISSIONS,
} as const satisfies Record<string, readonly Permission[]>;

export type AdminRole = keyof typeof ROLES;

interface Account {
  email: string;
  verified: boolean;
}

/**
 * The owner is the account at `ADMIN_EMAIL`, and only once that address is verified: anyone can
 * sign up with any address.
 */
export const roleOf = (
  user: Account | null | undefined,
  ownerEmail: string | undefined = process.env.ADMIN_EMAIL
): AdminRole | null => {
  const owner = ownerEmail?.trim().toLowerCase();
  if (!user || !owner || !user.verified) return null;
  return user.email.trim().toLowerCase() === owner ? 'owner' : null;
};

export const permissionsOf = (
  user: Account | null | undefined,
  ownerEmail?: string
): Permission[] => {
  const role = roleOf(user, ownerEmail);
  return role ? [...ROLES[role]] : [];
};

export const hasPermission = (
  user: Account | null | undefined,
  permission: Permission,
  ownerEmail?: string
): boolean => permissionsOf(user, ownerEmail).includes(permission);

/**
 * Accounts nobody can act on from the portal: your own (the Security page is for that) and any
 * account holding a role.
 */
export const isProtectedTarget = (
  actor: { userid: number },
  target: Account & { userid: number },
  ownerEmail?: string
): boolean => actor.userid === target.userid || roleOf(target, ownerEmail) !== null;
