import { UniqueConstraintError } from 'sequelize';
import sequelize from '@/utils/sequelize';
import Playlist from '@/models/music/playlist.model';
import PlaylistSong from '@/models/music/playlist-song.model';
import Song from '@/models/music/song.model';
import { parseSongIds } from '../../music/services/playlist-order.logic';
import { moderateText } from '@/utils/moderation';
import { privateRequest } from './privacy.logic';

export async function saveSelection(userId: number, input: unknown) {
  if (!input || typeof input !== 'object') return null;
  const { requestId, name, songs } = input as Record<string, unknown>;
  if (
    typeof requestId !== 'string' ||
    !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(requestId) ||
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 80 ||
    privateRequest(name) ||
    !Array.isArray(songs) ||
    !songs.length ||
    songs.length > 50 ||
    songs.some((id) => typeof id !== 'string')
  )
    return null;
  const ids = parseSongIds(songs);
  if (ids.length !== songs.length) return null;

  // A lost response can be retried, including while the first transaction is committing.
  const existing = async () => {
    const found = await Playlist.findOne({ where: { userId, assistantRequestId: requestId } });
    if (!found) return;
    const items = await PlaylistSong.findAll({
      where: { playlistId: found.id },
      attributes: ['songId'],
      order: [['position', 'ASC']],
    });
    if (
      found.name !== name.trim() ||
      items.length !== ids.length ||
      items.some((item, i) => item.songId !== ids[i])
    )
      return null;
    return { id: found.id, added: ids.length };
  };
  const prior = await existing();
  if (prior !== undefined) return prior;
  const check = await moderateText({ field: 'playlist name', value: name.trim(), mode: 'strict' });
  if (!check.allowed) return null;
  const catalog = await Song.findAll({ where: { songId: ids } });
  if (catalog.length !== ids.length) return null;
  const byId = new Map(catalog.map((row) => [row.songId, row]));
  try {
    return await sequelize.transaction(async (transaction) => {
      const playlist = await Playlist.create(
        { userId, name: name.trim(), assistantRequestId: requestId },
        { transaction }
      );
      await PlaylistSong.bulkCreate(
        ids.map((songId, i) => {
          const row = byId.get(songId)!;
          return {
            playlistId: playlist.id,
            songId,
            songRefId: row.id,
            songData: row.songData,
            position: i + 1,
          };
        }),
        { transaction }
      );
      return { id: playlist.id, added: ids.length };
    });
  } catch (error) {
    if (!(error instanceof UniqueConstraintError)) throw error;
    const replay = await existing();
    if (replay === undefined) throw error;
    return replay;
  }
}
