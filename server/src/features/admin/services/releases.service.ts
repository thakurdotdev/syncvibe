import { createHash } from 'node:crypto';
import type { Transaction } from 'sequelize';
import { DeleteObjectsCommand, S3Client } from '@aws-sdk/client-s3';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { AdminAuditLog, AppUpdate } from '@/models';
import sequelize from '@/utils/sequelize';
import { AdminError } from '../admin.errors';
import { apkKey, deletionOutcome, deletionPlan } from '../release.logic';
import type { Actor } from './actions.service';
import type { parseReleaseDeletion } from '../admin.validation';
import { releaseOrder } from '../../app-update/release-order';

export async function listReleases() {
  const rows = await AppUpdate.findAll({
    attributes: [
      'id',
      'version',
      'createdAt',
      'critical',
      'fileSize',
      'downloadUrl',
      'cleanupTarget',
    ],
    order: releaseOrder,
    raw: true,
  });
  const latest = rows.find((row) => !row.cleanupTarget);
  return rows.map((row) => ({
    id: row.id,
    version: row.version,
    createdAt: row.createdAt,
    critical: row.critical,
    fileSize: row.fileSize == null ? null : Number(row.fileSize),
    latest: row.id === latest?.id,
    pendingDeletion: !!row.cleanupTarget,
    managed: row.cleanupTarget
      ? row.cleanupTarget !== 'listing'
      : !!apkKey(row, process.env.R2_PUBLIC_URL),
  }));
}

function storageConfig() {
  const { R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME } = process.env;
  if (!R2_ENDPOINT || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET_NAME)
    throw new AdminError('APK storage is unavailable.', 503);
  return { R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME };
}

async function deleteApks(keys: string[]) {
  if (!keys.length) return new Set<string>();
  const { R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME } = storageConfig();
  const client = new S3Client({
    region: 'auto',
    endpoint: R2_ENDPOINT,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
    requestHandler: new NodeHttpHandler({ connectionTimeout: 3000, socketTimeout: 8000 }),
    maxAttempts: 1,
  });
  try {
    const result = await client.send(
      new DeleteObjectsCommand({
        Bucket: R2_BUCKET_NAME,
        Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: false },
      })
    );
    const removed = new Set((result.Deleted ?? []).flatMap((item) => (item.Key ? [item.Key] : [])));
    for (const error of result.Errors ?? []) {
      if (error.Key && error.Code === 'NoSuchKey') removed.add(error.Key);
    }
    return removed;
  } catch {
    throw new AdminError('Couldn’t confirm APK deletion. Retry the selected releases.', 502);
  } finally {
    client.destroy();
  }
}

// A retry must still refer to the original storage location. Never reinterpret a
// managed release as a listing-only deletion after a CDN or bucket change.
function storageTarget() {
  const { R2_ENDPOINT, R2_BUCKET_NAME } = storageConfig();
  return createHash('sha256')
    .update(JSON.stringify([R2_ENDPOINT, R2_BUCKET_NAME]))
    .digest('hex');
}

type Plan = ReturnType<typeof deletionPlan>;

async function audit(
  actor: Actor,
  reason: string,
  action: 'app.request_release_deletion' | 'app.delete_releases',
  releases: Plan,
  transaction: Transaction
) {
  await AdminAuditLog.create(
    {
      actorId: actor.user.userid,
      ipAddress: actor.ipAddress,
      reason,
      action,
      targetUserId: null,
      targetLabel: releases.map((item) => 'v' + item.version).join(', '),
      details: { releases },
    },
    { transaction }
  );
}

async function lockSelection(ids: number[], base: string, transaction: Transaction) {
  // Consistent lock order for overlapping batches. Only the selected versions
  // need to stay reserved while R2 is working.
  const selected = await AppUpdate.findAll({
    attributes: ['id', 'cleanupTarget'],
    where: { id: ids },
    order: releaseOrder,
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (selected.length !== ids.length)
    throw new AdminError('The release list changed. Refresh and select again.', 409);
  const rows = await AppUpdate.findAll({
    attributes: ['id', 'version', 'downloadUrl', 'cleanupTarget'],
    order: releaseOrder,
    transaction,
  });
  const plan = deletionPlan(rows, ids, base);
  const targets = new Map(selected.map((row) => [row.id, row.cleanupTarget]));
  const keys = plan.flatMap((item) => (item.key ? [item.key] : []));
  const storage = keys.length ? storageTarget() : null;
  for (const item of plan) {
    const target = targets.get(item.id);
    if (target && target !== (item.key ? storage : 'listing'))
      throw new AdminError('Release storage changed. Check the APK location before retrying.', 409);
  }
  return { plan, keys, storage, fresh: plan.filter((item) => !targets.get(item.id)) };
}

export async function removeReleases(
  actor: Actor,
  { ids, reason }: ReturnType<typeof parseReleaseDeletion>
) {
  const base = process.env.R2_PUBLIC_URL;
  if (!base) throw new AdminError('APK storage is unavailable.', 503);

  // Commit the intent and hide these rows before any irreversible storage operation.
  // The unique version remains reserved even if the process exits between transactions.
  await sequelize.transaction(async (transaction) => {
    const { fresh, storage } = await lockSelection(ids, base, transaction);
    if (!fresh.length) return;
    for (const managed of [true, false]) {
      const batch = fresh.filter((item) => !!item.key === managed).map((item) => item.id);
      if (!batch.length) continue;
      await AppUpdate.update(
        { cleanupTarget: managed ? storage : 'listing' },
        { where: { id: batch }, transaction }
      );
    }
    await audit(actor, reason, 'app.request_release_deletion', fresh, transaction);
  });

  // Serialize retries only for this batch. A lost reply or failed commit leaves
  // the intent intact. Repeating a delete of an absent key is safe.
  return sequelize.transaction(async (transaction) => {
    const { plan, keys, fresh } = await lockSelection(ids, base, transaction);
    if (fresh.length)
      throw new AdminError('Release cleanup was not recorded. Refresh and retry.', 409);
    const { deleted, failed } = deletionOutcome(plan, await deleteApks(keys));
    if (!deleted.length)
      throw new AdminError('APK cleanup is pending. Retry the selected releases.', 502);
    const deletedIds = deleted.map((item) => item.id);
    await AppUpdate.destroy({ where: { id: deletedIds }, transaction });
    await audit(actor, reason, 'app.delete_releases', deleted, transaction);
    return { deleted: deletedIds, failed: failed.map((item) => item.id) };
  });
}
