import { areFriends, sharingIds, publicUsers } from '../../music/services/friends.service';
import { loadProfile } from '../../music/services/listener.service';
import { getDislikes } from '../../music/services/dislike.service';
import { blockBetween } from '../../chat/services/block.service';
import { roomCatalog } from './select.service';
import { roomPicks } from './host.logic';
import { fitsSongLimit } from '@/utils/song-size';

export type MixOptions = {
  listenerIds: number[];
  limit: number;
  excludeSongIds: string[];
  skipped?: Record<string, unknown>;
};

export async function openingSong(host: number, guests: number[]) {
  const users = await publicUsers(guests);
  if (users.size !== guests.length) return null;
  const eligible = await Promise.all(
    guests.map(async (id) => {
      if (await blockBetween(host, id)) return null;
      return (await areFriends(host, id)) ? id : 0;
    })
  );
  if (eligible.includes(null)) return null;
  const shared = await sharingIds([host, ...guests]);
  const friends = shared.has(host)
    ? eligible.filter((id): id is number => !!id && shared.has(id))
    : [];
  const songs = await sharedMix({ listenerIds: [host, ...friends], limit: 1, excludeSongIds: [] });
  return songs[0] ?? null;
}

export async function sharedMix({ listenerIds, limit, excludeSongIds, skipped }: MixOptions) {
  const ids = [...new Set(listenerIds)];
  if (!ids.length) return [];
  const shared = await sharingIds(ids);
  const contributors = ids.filter((id) => shared.has(id)).slice(0, 8);
  const [songs, profiles, otherDislikes] = await Promise.all([
    roomCatalog(),
    Promise.all(contributors.map((id) => loadProfile(id))),
    Promise.all(ids.filter((id) => !contributors.includes(id)).map((id) => getDislikes(id))),
  ]);
  const dislikes = [...profiles.map((p) => p.dislikes), ...otherDislikes];
  return roomPicks(songs.filter(fitsSongLimit), profiles, dislikes, excludeSongIds, limit, skipped);
}
