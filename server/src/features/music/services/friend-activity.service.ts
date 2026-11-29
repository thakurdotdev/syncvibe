import { nowPlayingOf } from '@/socket/player/hub';
import { getUserGroups, musicGroups } from '@/socket/group-music/state';
import { blockBetween } from '@/features/chat/services/block.service';
import {
  areFriends,
  mutualFollowIds,
  publicUsers,
  sharingIds,
  type PublicUser,
} from './friends.service';

type SongData = Record<string, unknown>;

export interface FriendActivity {
  user: PublicUser;
  song: SongData | null;
  /** The room they're in, which friends can join. */
  room: { id: string; name: string; members: number } | null;
}

/** What someone is playing now, on their own player or in a room they're in, from memory. */
const activityOf = (userId: number): Omit<FriendActivity, 'user'> | null => {
  const roomId = [...getUserGroups(userId)].find((id) =>
    musicGroups.get(id)?.members.some((member) => String(member.userId) === String(userId))
  );
  const group = roomId ? musicGroups.get(roomId) : undefined;
  if (group) {
    return {
      song: group.current?.song ?? null,
      room: { id: group.id, name: group.name, members: group.members.length },
    };
  }
  const song = nowPlayingOf(String(userId));
  return song ? { song, room: null } : null;
};

/**
 * What the people you follow, and who follow you back, are playing now: on their own player or
 * in a room. Read from memory, so it costs nothing and is only ever current. People who turned
 * off sharing don't appear.
 */
export const friendsListeningNow = async (userId: number): Promise<FriendActivity[]> => {
  const friends = await sharingIds(await mutualFollowIds(userId));
  const active = [...friends].flatMap((friendId) => {
    const activity = activityOf(friendId);
    return activity ? [{ id: friendId, ...activity }] : [];
  });
  if (active.length === 0) return [];

  const users = await publicUsers(active.map((item) => item.id));
  return active.flatMap(({ id, ...activity }) => {
    const user = users.get(id);
    return user ? [{ user, ...activity }] : [];
  });
};

/**
 * What one person is playing now, for the header of your chat with them. The same rules as the
 * friends list, except that two people who have both written in one chat count as friends
 * (areFriends). Nothing if they turned off sharing, or either blocked the other.
 */
export const listeningNowOf = async (
  viewerId: number,
  userId: number
): Promise<Omit<FriendActivity, 'user'> | null> => {
  if (!Number.isSafeInteger(userId) || userId === viewerId) return null;
  const activity = activityOf(userId);
  if (!activity) return null;
  const [friends, sharing, block] = await Promise.all([
    areFriends(viewerId, userId),
    sharingIds([userId]),
    blockBetween(viewerId, userId),
  ]);
  return friends && sharing.has(userId) && !block ? activity : null;
};
