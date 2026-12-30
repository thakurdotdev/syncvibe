import assert from 'node:assert/strict';
import { it } from 'node:test';
import { S3Client, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import type { Actor } from './actions.service';

it('protects the latest release and audits only acknowledged APK deletions', async (t) => {
  const old = process.env;
  const base = 'https://cdn.example.org';
  process.env = {
    ...old,
    DATABASE_URL: 'postgres://localhost/releases_test',
    R2_PUBLIC_URL: base,
    R2_ENDPOINT: 'https://storage.example.org',
    R2_BUCKET_NAME: 'test-apks',
    R2_ACCESS_KEY_ID: 'test',
    R2_SECRET_ACCESS_KEY: 'test',
  };
  t.after(() => {
    process.env = old;
  });
  const { AppUpdate, AdminAuditLog } = await import('@/models');
  const { default: sequelize } = await import('@/utils/sequelize');
  const { removeReleases, listReleases } = await import('./releases.service');
  const actor = { user: { userid: 5 }, ipAddress: null } as Actor;
  const reason = 'Clean up old builds';
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  t.mock.method(sequelize, 'transaction', async (run) => run(tx));
  const rows = [3, 2, 1].map((id) => ({
    id,
    version: '1.0.' + id,
    downloadUrl: base + '/updates/syncvibe-v1.0.' + id + '.apk',
    fileSize: '100',
  }));
  t.mock.method(AppUpdate, 'findAll', async (options) => {
    assert.deepEqual(options.order, [
      ['createdAt', 'DESC'],
      ['id', 'DESC'],
    ]);
    if (!options.raw) {
      assert.equal(options.transaction, tx);
      assert.equal(options.lock, 'UPDATE');
    }
    return rows;
  });
  const destroy = t.mock.method(AppUpdate, 'destroy', async () => 1);
  const audit = t.mock.method(AdminAuditLog, 'create', async () => ({}));
  let offline = true;
  const storage = t.mock.method(S3Client.prototype, 'send', async (command) => {
    if (offline) throw new Error('offline');
    assert.ok(command instanceof DeleteObjectsCommand);
    assert.equal(command.input.Bucket, 'test-apks');
    assert.deepEqual(command.input.Delete?.Objects, [
      { Key: 'updates/syncvibe-v1.0.2.apk' },
      { Key: 'updates/syncvibe-v1.0.1.apk' },
    ]);
    return {
      Deleted: [{ Key: 'updates/syncvibe-v1.0.1.apk' }],
      Errors: [{ Key: 'updates/syncvibe-v1.0.2.apk' }],
    };
  });
  const list = await listReleases();
  assert.deepEqual(
    list.map((r) => r.latest),
    [true, false, false]
  );
  assert.equal(list[0]?.fileSize, 100);
  await assert.rejects(removeReleases(actor, { ids: [1, 3], reason }), /protected/);
  assert.equal(storage.mock.callCount(), 0);
  await assert.rejects(removeReleases(actor, { ids: [1, 2], reason }), /confirm APK/);
  assert.equal(destroy.mock.callCount(), 0);
  assert.equal(audit.mock.callCount(), 0);
  offline = false;
  assert.deepEqual(await removeReleases(actor, { ids: [1, 2], reason }), {
    deleted: [1],
    failed: [2],
  });
  assert.deepEqual(destroy.mock.calls[0]?.arguments, [{ where: { id: [1] }, transaction: tx }]);
  assert.deepEqual(audit.mock.calls[0]?.arguments, [
    {
      actorId: 5,
      ipAddress: null,
      action: 'app.delete_releases',
      reason,
      targetUserId: null,
      targetLabel: 'v1.0.1',
      details: { releases: [{ id: 1, version: '1.0.1', key: 'updates/syncvibe-v1.0.1.apk' }] },
    },
    { transaction: tx },
  ]);
});
