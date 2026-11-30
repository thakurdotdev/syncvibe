import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isSuspended, suspensionMessage } from './suspension';

const now = new Date('2026-11-30T12:00:00Z');

describe('isSuspended', () => {
  it('is false for an account that was never suspended', () => {
    assert.equal(isSuspended({ suspendedAt: null, suspendedUntil: null }, now), false);
    assert.equal(isSuspended({}, now), false);
  });

  it('is true until it is lifted when there is no end date', () => {
    assert.equal(isSuspended({ suspendedAt: new Date('2026-01-01') }, now), true);
  });

  it('lapses once the end date has passed', () => {
    const suspendedAt = new Date('2026-11-29T00:00:00Z');
    assert.equal(isSuspended({ suspendedAt, suspendedUntil: '2026-12-01T00:00:00Z' }, now), true);
    assert.equal(isSuspended({ suspendedAt, suspendedUntil: '2026-11-30T12:00:00Z' }, now), false);
    assert.equal(isSuspended({ suspendedAt, suspendedUntil: '2026-11-30T11:00:00Z' }, now), false);
  });

  it('ignores an end date without a suspension', () => {
    assert.equal(isSuspended({ suspendedAt: null, suspendedUntil: '2027-01-01' }, now), false);
  });
});

describe('suspensionMessage', () => {
  it('names the end date in UTC', () => {
    assert.match(
      suspensionMessage({ suspendedUntil: '2026-12-03T09:30:00Z' }),
      /until 3 Dec 2026.*09:30.*UTC/
    );
  });

  it('has no date when it lasts until lifted', () => {
    assert.equal(suspensionMessage({ suspendedUntil: null }), 'This account has been suspended');
  });
});
