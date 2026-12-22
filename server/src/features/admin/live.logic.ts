import type { SocketIdentity } from '@/socket/auth';

export function onlinePeople(identities: Iterable<SocketIdentity | undefined>) {
  const people = new Map<
    number,
    { userid: number; name: string; profilepic: string | null; platforms: ('app' | 'web')[] }
  >();
  for (const identity of identities) {
    if (!identity) continue;
    const { userId, name, picture, platform } = identity;
    const person = people.get(userId) ?? {
      userid: userId,
      name,
      profilepic: picture,
      platforms: [] as ('app' | 'web')[],
    };
    if (platform && !person.platforms.includes(platform)) person.platforms.push(platform);
    people.set(userId, person);
  }
  return people;
}

export function visibleListeners(
  viewer: number,
  mutual: number[],
  sharing: Set<number>,
  blocks: { blockerId: number; blockedId: number }[]
) {
  const allowed = new Set([viewer, ...mutual].filter((id) => sharing.has(id)));
  for (const block of blocks)
    allowed.delete(block.blockerId === viewer ? block.blockedId : block.blockerId);
  return allowed;
}

export function trackName(song: Record<string, unknown> | null) {
  const title = song?.name ?? song?.song ?? song?.title;
  return typeof title === 'string' ? title.slice(0, 180) : null;
}

// Room IDs are join codes. Never spread a room, queue item or member into this response.
export function roomSummary(
  room: {
    createdAt: number;
    name: string;
    createdBy: string | number;
    timeline: { playing: boolean };
    current: { song: Record<string, unknown> } | null;
  },
  connected: number[],
  allowed: Set<number>
) {
  if (!connected.length) return null;
  const members = connected.filter((id) => allowed.has(id));
  const host = Number(room.createdBy);
  const visible = members.length > 0;
  const playing = visible && room.timeline.playing && !!room.current;
  return {
    createdAt: room.createdAt,
    count: connected.length,
    members,
    name: visible ? room.name : null,
    host: members.includes(host) ? host : null,
    playing,
    track: playing ? trackName(room.current?.song ?? null) : null,
  };
}
