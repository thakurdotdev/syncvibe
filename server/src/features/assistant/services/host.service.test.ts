import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Server, Socket } from 'socket.io';

test('hosting respects blocks, capacity and sharing settings before inviting anyone', async (t) => {
  const redis = process.env.REDIS_URL;
  delete process.env.REDIS_URL;
  t.after(() => {
    if (redis !== undefined) process.env.REDIS_URL = redis;
  });
  const url = process.env.DATABASE_URL;
  const key = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = 'test-only';
  t.after(() => {
    if (key === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = key;
  });
  process.env.DATABASE_URL = 'postgres://localhost/assistant_test';
  t.after(() => {
    if (url === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = url;
  });
  const { openingSong } = await import('./host.service');
  const { default: db } = await import('@/utils/sequelize');
  const {
    User,
    ChatBlock,
    Follower,
    Conversation,
    HistorySong,
    SongLike,
    MusicTaste,
    ArtistDislike,
    SongDislike,
    UserEntitlement,
    Plan,
  } = await import('@/models/index');
  const { AssistantAccess } = await import('@/models/assistant-access.model');
  const { setupInviteHandlers } = await import('@/socket/group-music/invite-handlers');
  const { musicGroups } = await import('@/socket/group-music/state');
  let blocked = true;
  let friends = true;
  let capacity = 2;
  const profiles: number[] = [];
  t.mock.method(User, 'findAll', async () => [{ userid: 2 }, { userid: 3 }]);
  t.mock.method(User, 'findByPk', async (id: number) =>
    id === 1 ? { verified: true, isDeleted: false } : null
  );
  t.mock.method(AssistantAccess, 'findByPk', async () => ({ get: () => true }));
  t.mock.method(UserEntitlement, 'findOne', async () => null);
  t.mock.method(Plan, 'findOne', async () => ({ maxGroupMembers: capacity }));
  t.mock.method(ChatBlock, 'findAll', async () => (blocked ? [{ blockerId: 2 }] : []));
  t.mock.method(Follower, 'count', async () => (friends ? 2 : 0));
  t.mock.method(Conversation, 'findOne', async () => null);
  t.mock.method(MusicTaste, 'findAll', async () => [{ userId: 3 }]);
  t.mock.method(MusicTaste, 'findByPk', async (id: number) => {
    profiles.push(id);
    return { languages: id === 2 ? ['hindi'] : [], artists: [] };
  });
  for (const model of [HistorySong, SongLike, ArtistDislike, SongDislike])
    t.mock.method(model, 'findAll', async () => []);
  const songs = [
    { id: 'a', name: 'First' },
    { id: 'b', name: 'Second', language: 'hindi' },
  ];
  t.mock.method(db, 'query', async () => songs.map((songData) => ({ songData })));
  const handlers = new Map();
  const created: string[] = [];
  const rooms = new Set<string>();
  const socket = {
    join: (names: string[]) => names.forEach((name) => rooms.add(name)),
    leave: (name: string) => rooms.delete(name),
    connected: true,
    data: { identity: { name: 'Host' } },
    rooms,
    on: (key: string, fn: unknown) => handlers.set(key, fn),
    emit: (event: string) => created.push(event),
  };
  setupInviteHandlers(
    {
      sockets: { adapter: { rooms: new Map() } },
      to: () => ({ emit: () => {} }),
    } as unknown as Server,
    socket as unknown as Socket,
    1
  );
  const host = () =>
    new Promise<{ error: string; groupId: string; failed: number[] }>((resolve) =>
      handlers.get('assistant:host')(
        { name: 'Friday', deviceId: 'phone', guestIds: [2, 3] },
        resolve
      )
    );
  assert.match((await host()).error, /limit/);
  capacity = 3;
  assert.match((await host()).error, /guest list/);
  assert.equal(musicGroups.size, 0);
  assert.deepEqual(profiles, []);
  blocked = false;
  assert.equal((await openingSong(1, [2, 3]))?.id, 'b');
  assert.deepEqual(profiles.sort(), [1, 2]);
  profiles.length = 0;
  friends = false;
  assert.equal((await openingSong(1, [2, 3]))?.id, 'a');
  assert.deepEqual(profiles, [1]);
  // Guests become unavailable between validation and dispatch. No notifications should be sent.
  const result = await host();
  const group = musicGroups.get(result.groupId);
  assert.ok(group);
  if (group.endTimer) clearTimeout(group.endTimer);
  assert.equal(group.assistantMix, true);
  assert.equal(group.current?.song.id, 'a');
  assert.equal(group.timeline.playing, true);
  assert.deepEqual(result.failed, [2, 3]);
  assert.match((await host()).error, /current room/);
  assert.deepEqual(created, ['group-created']);
  musicGroups.clear();
});
