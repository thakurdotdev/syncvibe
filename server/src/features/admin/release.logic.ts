import { AdminError } from './admin.errors';

export interface Release {
  id: number;
  version: string;
  downloadUrl: string | null;
  cleanupTarget?: string | null;
}

// Only the exact key issued by our two Android publishers belongs to this release.
export function apkKey(row: Release, base: string | undefined) {
  if (!base || !/^[a-zA-Z0-9][a-zA-Z0-9.+_-]*$/.test(row.version)) return null;
  const key = `updates/syncvibe-v${row.version}.apk`;
  return row.downloadUrl === base + '/' + key ||
    row.downloadUrl === base.replace(/\/$/, '') + '/' + key
    ? key
    : null;
}

// A signed or encoded URL can still point at the same file as a public link.
function fileIdentity(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.origin + decodeURIComponent(url.pathname).replace(/\/{2,}/g, '/');
  } catch {
    return value.split(/[?#]/)[0];
  }
}

export function deletionPlan(rows: Release[], ids: number[], base: string | undefined) {
  const selected = new Set(ids);
  const latest = rows.find((row) => !row.cleanupTarget);
  if (latest && selected.has(latest.id))
    throw new AdminError('The latest Android release is protected.', 409);
  const targets = rows.filter((row) => selected.has(row.id));
  if (targets.length !== ids.length)
    throw new AdminError('The release list changed. Refresh and select again.', 409);
  const retained = new Set(
    rows
      .filter((row) => !row.cleanupTarget && !selected.has(row.id))
      .map((row) => fileIdentity(row.downloadUrl))
  );
  return targets.map((row) => {
    const key = apkKey(row, base);
    if (key && retained.has(fileIdentity(row.downloadUrl)))
      throw new AdminError('Another release still uses this APK.', 409);
    return { id: row.id, version: row.version, key };
  });
}

export function deletionOutcome(plan: ReturnType<typeof deletionPlan>, removed: Set<string>) {
  const deleted = plan.filter((item) => !item.key || removed.has(item.key));
  const failed = plan.filter((item) => item.key && !removed.has(item.key));
  return { deleted, failed };
}
