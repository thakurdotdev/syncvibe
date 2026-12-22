import { Op } from 'sequelize';
import { ChatBlock } from '@/models';
import { mutualFollowIds, sharingIds } from '@/features/music/services/friends.service';
import { getIO } from '@/utils/socket-emitter';
import { musicGroups } from '@/socket/group-music/state';
import { nowPlayingOf } from '@/socket/player/hub';
import { connectedListeners } from './room-analytics.service';
import { onlinePeople, visibleListeners, trackName, roomSummary } from '../live.logic';

export async function getLive(viewer: number) {
  const io = getIO();
  if (!io) return { people: [], rooms: [] };
  const [mutual, blocks] = await Promise.all([
    mutualFollowIds(viewer),
    ChatBlock.findAll({
      where: { [Op.or]: [{ blockerId: viewer }, { blockedId: viewer }] },
      attributes: ['blockerId', 'blockedId'],
    }),
  ]);
  const allowed = visibleListeners(viewer, mutual, await sharingIds([viewer, ...mutual]), blocks);
  const online = onlinePeople(
    Array.from(io.sockets.sockets.values(), (socket) => socket.data.identity)
  );
  const rooms = Array.from(musicGroups.values()).flatMap((room) => {
    const summary = roomSummary(room, connectedListeners(io, room), allowed);
    return summary ? [summary] : [];
  });
  const byMember = new Map(rooms.flatMap((room) => room.members.map((id) => [id, room] as const)));
  const people = Array.from(online.values(), (person) => {
    const room = byMember.get(person.userid);
    const song = !room && allowed.has(person.userid) ? nowPlayingOf(String(person.userid)) : null;
    return {
      ...person,
      room: room?.name ?? null,
      listening: room?.playing ?? !!song,
      track: room?.track ?? trackName(song),
    };
  });
  return { people, rooms };
}
