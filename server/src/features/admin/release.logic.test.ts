import { it } from 'node:test';
import assert from 'node:assert/strict';
import { parseReleaseDeletion } from './admin.validation';
import { apkKey, deletionOutcome, deletionPlan } from './release.logic';

const base = 'https://cdn.example.org';
const rows = [3, 2, 1].map((id) => ({
  id,
  version: '1.0.' + id,
  downloadUrl: base + '/updates/syncvibe-v1.0.' + id + '.apk',
}));

it('validates a bounded set of numeric IDs and an audit reason', () => {
  const reason = '  Remove old builds  ';
  assert.deepEqual(parseReleaseDeletion({ ids: [1, 2], reason }), {
    ids: [1, 2],
    reason: reason.trim(),
  });
  for (const ids of [
    null,
    [],
    ['1'],
    [1, 1],
    [-1],
    [0],
    [1.1],
    [2 ** 31],
    Array.from({ length: 1001 }, (_, i) => i + 1),
  ])
    assert.throws(() => parseReleaseDeletion({ ids, reason }));
  assert.throws(() => parseReleaseDeletion({ ids: [1], reason: ' ' }));
});

it('rejects a mixed batch containing the latest release or a stale ID before storage runs', () => {
  assert.throws(() => deletionPlan(rows, [1, 3], base), /protected/);
  assert.throws(() => deletionPlan(rows, [1, 4], base), /changed/);
  assert.throws(() => deletionPlan(rows.slice(1), [2], base), /protected/);
});

it('only addresses the canonical APK for the stored version and configured bucket URL', () => {
  assert.equal(apkKey(rows[0]!, base), 'updates/syncvibe-v1.0.3.apk');
  for (const downloadUrl of [
    null,
    rows[1]!.downloadUrl,
    'https://elsewhere.example/updates/syncvibe-v1.0.3.apk',
    base + '/other.apk',
  ])
    assert.equal(apkKey({ ...rows[0]!, downloadUrl }, base), null);
  assert.equal(
    apkKey({ id: 1, version: '../x', downloadUrl: base + '/updates/syncvibe-v../x.apk' }, base),
    null
  );
  assert.throws(
    () =>
      deletionPlan(
        [{ ...rows[0]!, downloadUrl: rows[1]!.downloadUrl + '?a=1' }, ...rows.slice(1)],
        [2],
        base
      ),
    /still uses/
  );
});

it('retains unacknowledged APKs for retry and deletes external listings without touching external files', () => {
  const plan = deletionPlan(
    [...rows, { id: 4, version: 'legacy', downloadUrl: null }],
    [1, 2, 4],
    base
  );
  const { deleted, failed } = deletionOutcome(plan, new Set(['updates/syncvibe-v1.0.2.apk']));
  assert.deepEqual(
    deleted.map((item) => item.id),
    [2, 4]
  );
  assert.deepEqual(
    failed.map((item) => item.id),
    [1]
  );
});

it('protects the latest published version and allows retrying a subset of hidden releases', () => {
  const pending = [
    { ...rows[0]!, cleanupTarget: 'listing', downloadUrl: rows[2]!.downloadUrl },
    rows[1]!,
    { ...rows[2]!, cleanupTarget: 'pending' },
  ];
  assert.throws(() => deletionPlan(pending, [2], base), /protected/);
  assert.equal(deletionPlan(pending, [1], base)[0]?.key, 'updates/syncvibe-v1.0.1.apk');
});
