import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBefore,
  parseFeedback,
  parseBeforeId,
  parseProfileFields,
  parseReason,
  parseSuspension,
  parseUserId,
  parseUserListQuery,
} from './admin.validation';

const now = new Date('2026-11-30T12:00:00Z');

describe('parseReason', () => {
  it('trims and keeps a reason', () => {
    assert.equal(parseReason('  spam links  '), 'spam links');
  });

  it('refuses a missing, short or overlong reason', () => {
    assert.throws(() => parseReason(undefined), /reason/);
    assert.throws(() => parseReason('  ok '), /reason/);
    assert.throws(() => parseReason('x'.repeat(501)), /under 500/);
  });
});

describe('parseUserId', () => {
  it('reads a positive id', () => assert.equal(parseUserId('42'), 42));
  it('answers 404 for anything else', () => {
    for (const bad of ['0', '-1', '1.5', 'abc', undefined]) {
      assert.throws(
        () => parseUserId(bad),
        (error: { statusCode?: number }) => {
          return error.statusCode === 404;
        }
      );
    }
  });
});

describe('parseSuspension', () => {
  it('lasts until lifted without an end date', () => {
    assert.deepEqual(parseSuspension({ reason: 'abuse in chat', until: null }, now), {
      reason: 'abuse in chat',
      until: null,
    });
    assert.equal(parseSuspension({ reason: 'abuse in chat' }, now).until, null);
  });

  it('keeps a future end date', () => {
    const { until } = parseSuspension({ reason: 'cool off', until: '2026-12-07T12:00:00Z' }, now);
    assert.equal(until?.toISOString(), '2026-12-07T12:00:00.000Z');
  });

  it('refuses a date in the past, too far ahead, or not a date', () => {
    assert.throws(
      () => parseSuspension({ reason: 'cool off', until: '2026-11-30T11:00:00Z' }, now),
      /future/
    );
    assert.throws(
      () => parseSuspension({ reason: 'cool off', until: '2032-01-01T00:00:00Z' }, now),
      /5 years/
    );
    assert.throws(() => parseSuspension({ reason: 'cool off', until: 'soon' }, now), /not a date/);
    assert.throws(() => parseSuspension({ reason: 'cool off', until: 12 }, now), /not a date/);
  });

  it('needs a reason', () => {
    assert.throws(() => parseSuspension({ until: null }, now), /reason/);
  });
});

describe('parseProfileFields', () => {
  it('keeps known fields in a fixed order', () => {
    assert.deepEqual(parseProfileFields(['picture', 'name']), ['name', 'picture']);
  });

  it('refuses nothing, or anything unknown', () => {
    assert.throws(() => parseProfileFields([]), /Choose/);
    assert.throws(() => parseProfileFields('name'), /Choose/);
    assert.throws(() => parseProfileFields(['name', 'email']), /Unknown/);
  });
});

describe('parseUserListQuery', () => {
  it('has defaults', () => {
    assert.deepEqual(parseUserListQuery({}), {
      q: '',
      filter: 'all',
      platform: null,
      page: 1,
      limit: 30,
    });
  });

  it('keeps dashboard drill-down filters when searching and paging', () => {
    for (const filter of ['online', 'today', 'pro'])
      assert.equal(parseUserListQuery({ filter, page: '2', q: 'sample' }).filter, filter);
  });
  it('accepts recent activity and a known platform', () => {
    const query = parseUserListQuery({ filter: 'active', platform: 'app' });
    assert.equal(query.filter, 'active');
    assert.equal(query.platform, 'app');
    assert.equal(parseUserListQuery({ platform: ['app'] }).platform, null);
  });

  it('keeps what it knows and bounds the rest', () => {
    assert.deepEqual(
      parseUserListQuery({ q: '  ana ', filter: 'suspended', page: '3', limit: '500' }),
      { q: 'ana', filter: 'suspended', platform: null, page: 3, limit: 50 }
    );
    assert.equal(parseUserListQuery({ filter: 'admins' }).filter, 'all');
    assert.equal(parseUserListQuery({ page: '-2' }).page, 1);
  });
});

describe('cursors', () => {
  it('reads a date or nothing', () => {
    assert.equal(parseBefore('2026-11-30T12:00:00Z')?.toISOString(), '2026-11-30T12:00:00.000Z');
    assert.equal(parseBefore('nope'), null);
    assert.equal(parseBefore(undefined), null);
  });

  it('reads an id or nothing', () => {
    assert.equal(parseBeforeId('15'), 15);
    assert.equal(parseBeforeId('0'), null);
    assert.equal(parseBeforeId('x'), null);
  });
});

describe('feedback', () => {
  const valid = { kind: 'bug', message: 'Player froze', appVersion: '1.43.15' };
  it('only stores the submission and version', () => {
    assert.deepEqual(
      parseFeedback({ ...valid, message: ' Player froze ', userId: 1, reviewed: true }),
      valid
    );
    assert.equal(
      parseFeedback({ ...valid, kind: 'idea', message: 'x'.repeat(2000) }).message.length,
      2000
    );
  });
  it('keeps only supported reproduction details on bug reports', () => {
    const details = {
      recent: 'Player → Queue → Background → Resumed',
      display: '390 × 780 dp · 100% text · dark · mono',
      network: 'WIFI',
      playback: 'Playing',
      device: 'Pixel 8 · Android 15',
    };
    const input = {
      ...valid,
      details: { ...details, playback: ' Playing ', logs: 'private', accountId: 42 },
    };
    assert.deepEqual(parseFeedback(input), { ...valid, details });
    assert.deepEqual(parseFeedback({ ...input, kind: 'idea' }), { ...valid, kind: 'idea' });
    assert.deepEqual(parseFeedback({ ...valid, details: { recent: '  ' } }), valid);
  });
  it('bounds and checks each optional field', () => {
    for (const details of [
      [],
      true,
      { network: 'x'.repeat(33) },
      { device: { id: 1 } },
      { recent: 'x'.repeat(101) },
      { display: 'x'.repeat(101) },
      { playback: 'x'.repeat(101) },
      { device: 'x'.repeat(201) },
      { network: '\0' },
    ])
      assert.throws(() => parseFeedback({ ...valid, details }));
  });
  it('rejects malformed submissions', () => {
    for (const invalid of [
      null,
      {},
      ...['  ', 'x'.repeat(2001), 'a\0b', 1].map((message) => ({ ...valid, message })),
      { ...valid, kind: 'other' },
      { ...valid, appVersion: 'bad' },
    ])
      assert.throws(() => parseFeedback(invalid));
  });
});
