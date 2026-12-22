import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onlinePeople, visibleListeners, trackName, roomSummary } from './live.logic';

test('one account with multiple sockets exposes platform names only', () => {
  const identity = {
    userId: 4,
    name: 'A',
    picture: null,
    sessionId: 'private',
    device: { name: 'device', mobile: true },
    platform: 'app' as const,
  };
  assert.deepEqual(
    [...onlinePeople([undefined, identity, identity, { ...identity, platform: 'web' }]).values()],
    [{ userid: 4, name: 'A', profilepic: null, platforms: ['app', 'web'] }]
  );
});
test('both block directions, sharing opt-outs and non-mutual accounts stay private', () => {
  assert.deepEqual(
    [
      ...visibleListeners(1, [2, 3, 4, 5], new Set([1, 2, 3, 4, 6]), [
        { blockerId: 1, blockedId: 3 },
        { blockerId: 4, blockedId: 1 },
      ]),
    ],
    [1, 2]
  );
  assert.equal(trackName({ song: 'Track', url: 'private' }), 'Track');
  assert.equal(trackName({ name: {} }), null);
});

test('room summaries omit join codes, private participants, queue data and paused tracks', () => {
  const room = {
    id: 'private',
    name: 'Music',
    createdBy: '3',
    createdAt: 123,
    timeline: { playing: true },
    current: { song: { name: 'Song', url: 'private' } },
  };
  assert.equal(roomSummary(room, [], new Set([3])), null);
  assert.deepEqual(roomSummary(room, [2, 3], new Set()), {
    createdAt: 123,
    count: 2,
    name: null,
    host: null,
    playing: false,
    track: null,
    members: [],
  });
  assert.deepEqual(roomSummary(room, [2, 3], new Set([2])), {
    createdAt: 123,
    count: 2,
    name: 'Music',
    host: null,
    playing: true,
    track: 'Song',
    members: [2],
  });
  room.timeline.playing = false;
  const paused = roomSummary(room, [3], new Set([3]));
  assert.equal(paused?.host, 3);
  assert.equal(paused?.track, null);
  assert.equal(paused?.playing, false);
});
