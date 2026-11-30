import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasPermission,
  isProtectedTarget,
  permissionsOf,
  PERMISSIONS,
  roleOf,
} from './admin.permissions';

const OWNER = 'owner@example.com';
const owner = { userid: 1, email: 'owner@example.com', verified: true };
const someone = { userid: 2, email: 'someone@example.com', verified: true };

describe('roleOf', () => {
  it('makes the verified ADMIN_EMAIL account the owner', () => {
    assert.equal(roleOf(owner, OWNER), 'owner');
  });

  it('ignores capitals and spaces in either address', () => {
    assert.equal(
      roleOf({ ...owner, email: 'Owner@Example.com' }, ` ${OWNER.toUpperCase()} `),
      'owner'
    );
  });

  it('gives no role to an unverified account at the owner address', () => {
    assert.equal(roleOf({ ...owner, verified: false }, OWNER), null);
  });

  it('gives no role to anyone else', () => {
    assert.equal(roleOf(someone, OWNER), null);
    assert.equal(roleOf(undefined, OWNER), null);
  });

  it('gives nobody a role when ADMIN_EMAIL is not set', () => {
    assert.equal(roleOf(owner, undefined), null);
    assert.equal(roleOf(owner, ''), null);
  });
});

describe('permissionsOf', () => {
  it('gives the owner every permission', () => {
    assert.deepEqual(permissionsOf(owner, OWNER), [...PERMISSIONS]);
    assert.equal(hasPermission(owner, 'users.delete', OWNER), true);
  });

  it('gives everyone else none', () => {
    assert.deepEqual(permissionsOf(someone, OWNER), []);
    assert.equal(hasPermission(someone, 'users.view', OWNER), false);
  });

  it('returns a copy that callers can not use to change the role', () => {
    permissionsOf(owner, OWNER).pop();
    assert.equal(permissionsOf(owner, OWNER).length, PERMISSIONS.length);
  });
});

describe('isProtectedTarget', () => {
  it('protects your own account', () => {
    assert.equal(isProtectedTarget(owner, owner, OWNER), true);
  });

  it('protects any account holding a role', () => {
    assert.equal(isProtectedTarget({ userid: 9 }, owner, OWNER), true);
  });

  it('leaves other accounts open to action', () => {
    assert.equal(isProtectedTarget(owner, someone, OWNER), false);
  });
});
