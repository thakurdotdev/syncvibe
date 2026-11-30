import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fillDays, mergeTimeline } from './admin.logic';

const at = (minute: number) => ({ at: new Date(Date.UTC(2026, 10, 30, 12, minute)) });
const minutes = (items: { at: Date }[]) => items.map((item) => item.at.getUTCMinutes());

describe('mergeTimeline', () => {
  it('merges newest first and ends when no source was full', () => {
    const page = mergeTimeline([[at(50), at(10)], [at(30)]], 5);
    assert.deepEqual(minutes(page.items), [50, 30, 10]);
    assert.equal(page.nextBefore, null);
  });

  it('stops at the oldest item of a full source, where others may have more', () => {
    // The first source is full at minute 40; the second has older items, but the first may
    // have more between 40 and 20 that were not fetched.
    const page = mergeTimeline(
      [
        [at(50), at(40)],
        [at(45), at(20)],
      ],
      2
    );
    assert.deepEqual(minutes(page.items), [50, 45, 40]);
    assert.equal(page.nextBefore, at(40).at.toISOString());
  });

  it('uses the newest cutoff when several sources are full', () => {
    const page = mergeTimeline(
      [
        [at(50), at(40)],
        [at(45), at(42)],
      ],
      2
    );
    assert.deepEqual(minutes(page.items), [50, 45, 42]);
    assert.equal(page.nextBefore, at(42).at.toISOString());
  });

  it('handles nothing at all', () => {
    assert.deepEqual(mergeTimeline([[], []], 3), { items: [], nextBefore: null });
  });
});

describe('fillDays', () => {
  const today = new Date('2026-11-30T18:00:00Z');

  it('gives every day, oldest first, with 0 for days without rows', () => {
    const days = fillDays(
      [
        { day: new Date('2026-11-30T00:00:00Z'), count: '4' },
        { day: '2026-11-28T00:00:00.000Z', count: 2 },
      ],
      3,
      today
    );
    assert.deepEqual(days, [
      { day: '2026-11-28', count: 2 },
      { day: '2026-11-29', count: 0 },
      { day: '2026-11-30', count: 4 },
    ]);
  });

  it('drops rows outside the range', () => {
    const days = fillDays([{ day: '2026-11-01T00:00:00Z', count: 9 }], 2, today);
    assert.deepEqual(days, [
      { day: '2026-11-29', count: 0 },
      { day: '2026-11-30', count: 0 },
    ]);
  });
});
