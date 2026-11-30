/** Whether an account is suspended. Columns added by src/migrations/025_admin_portal.ts. */
export interface SuspensionFields {
  suspendedAt?: Date | string | null;
  /** Null (while suspended) means until someone lifts it. */
  suspendedUntil?: Date | string | null;
}

/** A suspension with an end date lapses by itself once that date has passed. */
export const isSuspended = (user: SuspensionFields, now: Date = new Date()): boolean =>
  Boolean(user.suspendedAt) &&
  (!user.suspendedUntil || new Date(user.suspendedUntil).getTime() > now.getTime());

/** What a suspended account sees when it tries to sign in. The reason stays with the admins. */
export const suspensionMessage = (user: SuspensionFields): string => {
  if (!user.suspendedUntil) return 'This account has been suspended';
  const until = new Date(user.suspendedUntil).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  });
  return `This account has been suspended until ${until}`;
};
