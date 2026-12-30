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
    attributes: ['id', 'version', 'createdAt', 'critical', 'fileSize', 'downloadUrl'],
    order: releaseOrder,
    raw: true,
  });
  return rows.map((row, index) => ({
    id: row.id,
    version: row.version,
    createdAt: row.createdAt,
    critical: row.critical,
    fileSize: row.fileSize == null ? null : Number(row.fileSize),
    latest: index === 0,
    managed: !!apkKey(row, process.env.R2_PUBLIC_URL),
  }));
}

async function deleteApks(keys: string[]) {
  if (!keys.length) return new Set<string>();
  const { R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME } = process.env;
  if (!R2_ENDPOINT || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET_NAME)
    throw new AdminError('APK storage is unavailable.', 503);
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
    return new Set((result.Deleted ?? []).flatMap((item) => (item.Key ? [item.Key] : [])));
  } catch {
    throw new AdminError('Couldn’t confirm APK deletion. Retry the selected releases.', 502);
  } finally {
    client.destroy();
  }
}

export async function removeReleases(
  actor: Actor,
  { ids, reason }: ReturnType<typeof parseReleaseDeletion>
) {
  if (!process.env.R2_PUBLIC_URL) throw new AdminError('APK storage is unavailable.', 503);
  return sequelize.transaction(async (transaction) => {
    // Lock in publication order until R2 acknowledges the keys. The unique version
    // stays reserved while a delete is in flight, including on a concurrent retry.
    const rows = await AppUpdate.findAll({
      attributes: ['id', 'version', 'downloadUrl'],
      order: releaseOrder,
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const plan = deletionPlan(rows, ids, process.env.R2_PUBLIC_URL);
    const keys = plan.flatMap((item) => (item.key ? [item.key] : []));
    const { deleted, failed } = deletionOutcome(plan, await deleteApks(keys));
    if (!deleted.length) throw new AdminError('Couldn’t delete the APKs. Try again.', 502);
    const deletedIds = deleted.map((item) => item.id);
    await AppUpdate.destroy({ where: { id: deletedIds }, transaction });
    await AdminAuditLog.create(
      {
        actorId: actor.user.userid,
        ipAddress: actor.ipAddress,
        reason,
        action: 'app.delete_releases',
        targetUserId: null,
        targetLabel: deleted.map((item) => 'v' + item.version).join(', '),
        details: { releases: deleted },
      },
      { transaction }
    );
    return { deleted: deletedIds, failed: failed.map((item) => item.id) };
  });
}
