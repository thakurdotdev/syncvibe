import assert from 'node:assert/strict';
import { it } from 'node:test';
import { S3Client, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import type { Actor } from './actions.service';

it('commits the request before R2 and resumes after a lost reply or database rollback', async (t) => {
  const old = process.env;
  const base = 'https://cdn.example.org';
  process.env = {
    ...old,
    DATABASE_URL: 'postgres://localhost/releases_test',
    RESEND_API_KEY: 'test',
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
  let rows = [3, 2, 1].map((id) => ({
    id,
    version: '1.0.' + id,
    downloadUrl: base + '/updates/syncvibe-v1.0.' + id + '.apk',
    fileSize: '100',
    cleanupTarget: null as string | null,
  }));
  const events: string[] = [];
  let committedRequests = 0;
  let failAudit = true;
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  t.mock.method(sequelize, 'transaction', async (run) => {
    const before = structuredClone(rows);
    const length = events.length;
    try {
      const result = await run(tx);
      committedRequests = events.filter((e) => e === 'app.request_release_deletion').length;
      return result;
    } catch (error) {
      rows = before;
      events.length = length;
      throw error;
    }
  });
  t.mock.method(AppUpdate, 'findAll', async (options) => {
    assert.deepEqual(options.order, [
      ['createdAt', 'DESC'],
      ['id', 'DESC'],
    ]);
    if (options.where?.id) {
      assert.equal(options.lock, 'UPDATE');
      assert.equal(options.transaction, tx);
      return rows.filter((r) => options.where.id.includes(r.id));
    }
    if (options.where?.cleanupTarget === null) return rows.filter((row) => !row.cleanupTarget);
    return rows;
  });
  t.mock.method(AppUpdate, 'update', async (data, options) => {
    assert.equal(options.transaction, tx);
    for (const row of rows)
      if (options.where.id.includes(row.id)) row.cleanupTarget = data.cleanupTarget;
  });
  t.mock.method(AppUpdate, 'destroy', async (options) => {
    assert.equal(options.transaction, tx);
    rows = rows.filter((row) => !options.where.id.includes(row.id));
  });
  t.mock.method(AdminAuditLog, 'create', async (entry, options) => {
    assert.equal(options.transaction, tx);
    assert.equal(entry.actorId, actor.user.userid);
    assert.equal(entry.reason, reason);
    if (failAudit) throw new Error('audit write failed');
    events.push(entry.action);
  });
  const sent: string[][] = [];
  t.mock.method(S3Client.prototype, 'send', async (command) => {
    assert.equal(committedRequests, 1);
    assert.ok(command instanceof DeleteObjectsCommand);
    assert.equal(command.input.Bucket, 'test-apks');
    const keys = command.input.Delete!.Objects!.map((obj) => obj.Key!);
    sent.push(keys);
    if (sent.length === 1) throw new Error('lost response');
    if (sent.length === 2) return { Deleted: keys.map((Key) => ({ Key })) };
    return {
      Errors: keys.map((Key) => ({
        Key,
        Code: Key.endsWith('1.apk') ? 'NoSuchKey' : 'AccessDenied',
      })),
    };
  });
  const request = { ids: [1, 2], reason };
  const list = await listReleases();
  assert.deepEqual(
    list.map((row) => row.latest),
    [true, false, false]
  );
  assert.equal(list[0]?.fileSize, 100);
  await assert.rejects(removeReleases(actor, { ids: [1, 3], reason }), /protected/);
  await assert.rejects(removeReleases(actor, request), /audit write failed/);
  assert.equal(sent.length, 0);
  assert.ok(rows.every((row) => !row.cleanupTarget));
  failAudit = false;
  await assert.rejects(removeReleases(actor, request), /confirm APK/);
  assert.deepEqual(events, ['app.request_release_deletion']);
  assert.deepEqual(
    (await listReleases()).map((row) => row.pendingDeletion),
    [false, true, true]
  );
  const { getAllUpdates } = await import('../../app-update/app-update.controller');
  let history: number[] = [];
  await getAllUpdates(
    {} as never,
    {
      status() {
        return this;
      },
      json({ updates }: { updates: { id: number }[] }) {
        history = updates.map((row) => row.id);
      },
    } as never
  );
  assert.deepEqual(history, [3]);
  process.env.R2_BUCKET_NAME = 'different';
  await assert.rejects(removeReleases(actor, request), /storage changed/);
  process.env.R2_BUCKET_NAME = 'test-apks';
  failAudit = true;
  await assert.rejects(removeReleases(actor, request), /audit write failed/);
  assert.deepEqual(
    rows.map((row) => row.id),
    [3, 2, 1]
  );
  assert.deepEqual(events, ['app.request_release_deletion']);
  failAudit = false;
  assert.deepEqual(await removeReleases(actor, request), { deleted: [1], failed: [2] });
  assert.deepEqual(events, ['app.request_release_deletion', 'app.delete_releases']);
  assert.deepEqual(
    rows.map((row) => row.id),
    [3, 2]
  );
  assert.deepEqual(
    sent,
    Array(3).fill(['updates/syncvibe-v1.0.2.apk', 'updates/syncvibe-v1.0.1.apk'])
  );
  await assert.rejects(removeReleases(actor, request), /changed/);
  assert.equal(sent.length, 3);
});
