import { createHmac } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import type { Server } from 'socket.io';
import type { SocketIdentity } from '@/socket/auth';
import { musicGroups, roomOf, type MusicGroup } from '@/socket/group-music/state';
import sequelize from '@/utils/sequelize';
import { getIO } from '@/utils/socket-emitter';

const logFailure = (error: Error) => console.error('Room analytics write failed:', error.name);

export const connectedListeners = (io: Server, room: MusicGroup): number[] => {
  const users = new Set<number>();
  for (const socketId of io.sockets.adapter.rooms.get(roomOf(room.id)) ?? []) {
    const identity = io.sockets.sockets.get(socketId)?.data.identity as SocketIdentity | undefined;
    if (identity) users.add(identity.userId);
  }
  return [...users].sort((a, b) => a - b);
};

export const liveSharedRooms = (io: Server | null): number =>
  io
    ? [...musicGroups.values()].filter((room) => connectedListeners(io, room).length >= 2).length
    : 0;

export const recordRoomCreated = (room: MusicGroup): void => {
  void sequelize
    .query(
      `INSERT INTO admin_room_creations (room_id, created_at)
     VALUES (:roomId, :createdAt) ON CONFLICT DO NOTHING`,
      { replacements: { roomId: room.id, createdAt: new Date(room.createdAt) } }
    )
    .catch(logFailure);
};

const observed = new WeakMap<MusicGroup, { day: string; rosters: Set<string> }>();

export const recordRoomListening = (io: Server, room: MusicGroup): void => {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!room.timeline.playing || !secret) return;
  const users = connectedListeners(io, room);
  if (users.length < 2) return;
  // Store a keyed roster so repeat groups can be counted without storing participant identities.
  const roster = createHmac('sha256', secret)
    .update(`admin-room-roster:${users.join(',')}`)
    .digest('hex');
  const day = new Date().toISOString().slice(0, 10);
  let sample = observed.get(room);
  if (sample?.day !== day) {
    sample = { day, rosters: new Set() };
    observed.set(room, sample);
  }
  const { rosters } = sample;
  if (rosters.has(roster)) return;
  rosters.add(roster);
  void sequelize
    .query(
      `INSERT INTO admin_room_listening (room_id, day, roster)
     VALUES (:roomId, :day, :roster) ON CONFLICT DO NOTHING`,
      { replacements: { roomId: room.id, day, roster } }
    )
    .catch((error) => {
      rosters.delete(roster);
      logFailure(error);
    });
};

export const sampleRooms = (io: Server): void => {
  for (const room of musicGroups.values()) recordRoomListening(io, room);
};

export const getRoomAnalytics = async (start: Date, end: Date) => {
  const firstDay = start.toISOString().slice(0, 10);
  const endDay = end.toISOString().slice(0, 10);
  const [row] = await sequelize.query<{ created: number; shared: number; repeatingGroups: number }>(
    `WITH observations AS (
       SELECT room_id, day, roster FROM admin_room_listening WHERE day >= :firstDay AND day <= :endDay
     )
     SELECT
       (SELECT count(*)::int FROM admin_room_creations WHERE created_at >= :start AND created_at < :end) AS created,
       (SELECT count(DISTINCT room_id)::int FROM observations) AS shared,
       (SELECT count(*)::int FROM (
          SELECT roster FROM observations GROUP BY roster HAVING count(DISTINCT day) >= 2
       ) AS repeat_rosters) AS "repeatingGroups"`,
    { replacements: { start, end, firstDay, endDay }, type: QueryTypes.SELECT }
  );
  return { ...row!, live: liveSharedRooms(getIO()) };
};
