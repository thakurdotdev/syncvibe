import type { Request, Response } from 'express';
import { fn, col, literal, Op, QueryTypes, type Order } from 'sequelize';
import { Playlist, PlaylistSong, Song } from '@/models/index';
import sequelize from '@/utils/sequelize';
import { catalogSong, UnknownSongError } from './services/catalog.service';
import { parseItemIds, parseSongIds } from './services/playlist-order.logic';
import { moderateTexts, type TextModerationInput } from '@/utils/moderation';

/**
 * Songs you placed by reordering, in that order, after any without a place: those are songs
 * added since (or a playlist never reordered), newest first.
 */
const playlistSongOrder: Order = [
  ['position', 'ASC NULLS FIRST'],
  ['createdat', 'DESC'],
  ['id', 'DESC'],
];

/** The cause is for the log: database errors describe our tables. */
const failed = (res: Response, error: unknown) => {
  if (error instanceof UnknownSongError) {
    res.status(404).json({ error: error.message });
    return;
  }
  console.error('Playlist request failed:', error);
  res.status(500).json({ error: 'Something went wrong' });
};

/** New songs are asked of the song API this many at a time. */
const CATALOG_BATCH = 6;

/**
 * The catalog's rows for these songs, in their order. A song the song API doesn't know, or
 * couldn't be asked about, is left out rather than failing the rest.
 */
const catalogSongs = async (songIds: string[]): Promise<Song[]> => {
  const stored = await Song.findAll({ where: { songId: songIds } });
  const bySongId = new Map(stored.map((song) => [song.songId, song]));
  const missing = songIds.filter((id) => !bySongId.has(id));
  for (let i = 0; i < missing.length; i += CATALOG_BATCH) {
    const batch = missing.slice(i, i + CATALOG_BATCH);
    const results = await Promise.allSettled(batch.map((id) => catalogSong({ id })));
    results.forEach((result) => {
      if (result.status === 'fulfilled') bySongId.set(result.value.songId, result.value);
      else if (!(result.reason instanceof UnknownSongError)) {
        console.error('Could not catalog a song for a new playlist:', result.reason);
      }
    });
  }
  const rows = songIds.flatMap((id) => bySongId.get(id) ?? []);
  // Two ids can name one catalog row; a playlist holds each row once.
  const seen = new Set<number>();
  return rows.filter((song) => !seen.has(song.id) && seen.add(song.id));
};

/**
 * Makes a playlist. With `songs` (ids, or songs as `{ id }`) it starts with them, in that order:
 * saving an album, an artist's songs or any other list as a playlist of your own.
 */
export const createPlaylist = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, description, songs } = req.body as {
      name: string;
      description?: string;
      songs?: unknown;
    };
    const userId = req.user!.userid;
    const fieldsToModerate: TextModerationInput[] = [];
    if (typeof name === 'string' && name.trim()) {
      fieldsToModerate.push({ field: 'playlist name', value: name.trim().slice(0, 200) });
    }
    if (typeof description === 'string' && description.trim()) {
      fieldsToModerate.push({ field: 'playlist description', value: description.trim() });
    }
    if (fieldsToModerate.length > 0) {
      const check = await moderateTexts(fieldsToModerate);
      if (!check.allowed) {
        res.status(400).json({ message: check.message ?? "That playlist text isn't allowed" });
        return;
      }
    }
    const songIds = parseSongIds(songs);
    if (songIds.length === 0) {
      const playlist = await Playlist.create({ name, description, userId });
      res.status(200).json({ message: 'Playlist created', data: playlist });
      return;
    }

    const title = typeof name === 'string' ? name.trim().slice(0, 200) : '';
    if (!title) {
      res.status(400).json({ message: 'Give the playlist a name' });
      return;
    }
    const rows = await catalogSongs(songIds);
    if (rows.length === 0) {
      res.status(502).json({ message: "Couldn't get these songs. Try again." });
      return;
    }

    const playlist = await sequelize.transaction(async (transaction) => {
      const created = await Playlist.create({ name: title, description, userId }, { transaction });
      await PlaylistSong.bulkCreate(
        rows.map((song, index) => ({
          playlistId: created.id,
          songRefId: song.id,
          songId: song.songId,
          songData: song.songData,
          position: index + 1,
        })),
        { transaction }
      );
      return created;
    });
    res.status(200).json({
      message: 'Playlist created',
      data: playlist,
      added: rows.length,
      skipped: songIds.length - rows.length,
    });
  } catch (error) {
    failed(res, error);
  }
};

export const updatePlaylist = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, description, id } = req.body as {
      name: string;
      description?: string;
      id: number;
    };
    const userId = req.user!.userid;
    const playlist = await Playlist.findOne({ where: { id, userId } });
    if (!playlist) {
      res.status(404).json({ message: 'Playlist not found' });
      return;
    }

    const fieldsToModerate: TextModerationInput[] = [];
    if (typeof name === 'string' && name.trim() && name !== playlist.name) {
      fieldsToModerate.push({ field: 'playlist name', value: name.trim().slice(0, 200) });
    }
    if (
      typeof description === 'string' &&
      description.trim() &&
      description !== playlist.description
    ) {
      fieldsToModerate.push({ field: 'playlist description', value: description.trim() });
    }
    if (fieldsToModerate.length > 0) {
      const check = await moderateTexts(fieldsToModerate);
      if (!check.allowed) {
        res.status(400).json({ message: check.message ?? "That playlist text isn't allowed" });
        return;
      }
    }

    await Playlist.update({ name, description }, { where: { id } });
    res.status(200).json({ message: 'Playlist updated' });
  } catch (error) {
    failed(res, error);
  }
};

export const deletePlaylist = async (req: Request, res: Response): Promise<void> => {
  try {
    const { playlistId } = req.body as { playlistId: number };
    const userId = req.user!.userid;
    const playlist = await Playlist.findOne({ where: { id: playlistId, userId } });
    if (!playlist) {
      res.status(404).json({ error: 'Playlist not found' });
      return;
    }

    await sequelize.transaction(async (transaction) => {
      await PlaylistSong.destroy({ where: { playlistId }, transaction });
      await Playlist.destroy({ where: { id: playlistId }, transaction });
    });

    res.status(200).json({ message: 'Playlist deleted' });
  } catch (error) {
    failed(res, error);
  }
};

export const addSongToPlaylist = async (req: Request, res: Response): Promise<void> => {
  try {
    const { playlistId, songData: rawSongData } = req.body as {
      playlistId: number;
      songData: unknown;
    };
    const userId = req.user!.userid;

    const songData =
      typeof rawSongData === 'string'
        ? (JSON.parse(rawSongData) as Record<string, unknown>)
        : (rawSongData as Record<string, unknown>);

    const playlist = await Playlist.findOne({ where: { id: playlistId, userId } });
    if (!playlist) {
      res.status(404).json({ error: 'Playlist not found' });
      return;
    }

    const song = await catalogSong(songData);

    const alreadyAdded = await PlaylistSong.findOne({ where: { playlistId, songRefId: song.id } });
    if (alreadyAdded) {
      res.status(400).json({ message: 'Song already added to playlist' });
      return;
    }

    await PlaylistSong.create({
      playlistId,
      songRefId: song.id,
      songId: song.songId,
      songData: song.songData,
    });
    res.status(201).json({ message: 'Song added to playlist' });
  } catch (error) {
    failed(res, error);
  }
};

export const removeSongFromPlaylist = async (req: Request, res: Response): Promise<void> => {
  try {
    const { playlistId, songId, songIds } = req.body as {
      playlistId: number;
      songId?: string;
      songIds?: string[];
    };
    // One song, or several picked together and confirmed once.
    const ids = (Array.isArray(songIds) ? songIds : [songId])
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
      .slice(0, 500);
    if (ids.length === 0) {
      res.status(400).json({ error: 'songId or songIds is required' });
      return;
    }
    const userId = req.user!.userid;
    const playlist = await Playlist.findOne({ where: { id: playlistId, userId } });
    if (!playlist) {
      res.status(404).json({ error: 'Playlist not found' });
      return;
    }

    // Older rows may only point at the song by its catalog row.
    const songs = await Song.findAll({ where: { songId: ids }, attributes: ['id'], raw: true });
    const removed = await PlaylistSong.destroy({
      where: {
        playlistId,
        [Op.or]: [{ songId: ids }, { songRefId: songs.map((song) => song.id) }],
      },
    });
    res.status(200).json({ message: 'Removed from playlist', removed });
  } catch (error) {
    failed(res, error);
  }
};

/**
 * Saves the order of a playlist: `itemIds` are its rows (the `id` of each song in `details`),
 * top first. A row added meanwhile on another device isn't in the list; it gets no place, so it
 * shows first, as a new song does. Ids that aren't on this playlist are ignored.
 */
export const reorderPlaylist = async (req: Request, res: Response): Promise<void> => {
  try {
    const { playlistId, itemIds } = req.body as { playlistId: number; itemIds: unknown };
    const ids = parseItemIds(itemIds);
    if (!ids) {
      res.status(400).json({ error: 'itemIds must be a list of playlist song ids' });
      return;
    }
    const userId = req.user!.userid;
    const playlist = await Playlist.findOne({ where: { id: playlistId, userId } });
    if (!playlist) {
      res.status(404).json({ error: 'Playlist not found' });
      return;
    }

    // One statement for the whole playlist. The ids are checked integers, so writing them
    // into the SQL is safe.
    await PlaylistSong.update(
      { position: literal(`array_position(ARRAY[${ids.join(',')}]::int[], id)`) },
      { where: { playlistId: playlist.id } }
    );
    res.status(200).json({ message: 'Playlist reordered' });
  } catch (error) {
    failed(res, error);
  }
};

export const getPlaylists = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.userid;
    if (!userId) {
      res.status(400).json({ message: 'Invalid user' });
      return;
    }

    const playlists = await Playlist.findAll({
      where: { userId },
      attributes: [
        'id',
        'name',
        'description',
        'createdat',
        [fn('COUNT', col('songs.id')), 'songCount'],
        [fn('MAX', col('songs.createdat')), 'lastAddedAt'],
      ],
      include: [{ model: PlaylistSong, as: 'songs', attributes: [] }],
      order: [['createdat', 'DESC']],
      group: ['Playlist.id'],
    });

    const playlistIds = playlists.map((playlist) => playlist.id);
    type PlaylistPreviewRow = {
      playlistId: number;
      playlistSongId: number;
      songRefId: number | null;
      playlistSongData: unknown;
      songData: unknown;
      createdat: Date;
    };

    const previewRows = playlistIds.length
      ? ((await sequelize.query(
          `
            SELECT
              ranked."playlistId" AS "playlistId",
              ranked.id AS "playlistSongId",
              ranked."songRefId" AS "songRefId",
              ranked."songData" AS "playlistSongData",
              s."songData" AS "songData",
              ranked."createdat" AS "createdat"
            FROM (
              SELECT
                ps."playlistId",
                ps.id,
                ps."songRefId",
                ps."songData",
                ps."createdat",
                ROW_NUMBER() OVER (
                  PARTITION BY ps."playlistId"
                  ORDER BY ps.position ASC NULLS FIRST, ps."createdat" DESC, ps.id DESC
                ) AS preview_rank
              FROM playlist_songs ps
              WHERE ps."playlistId" IN (:playlistIds)
            ) ranked
            LEFT JOIN songs s ON s.id = ranked."songRefId"
            WHERE ranked.preview_rank <= 5
            ORDER BY ranked."playlistId", ranked.preview_rank
          `,
          { replacements: { playlistIds }, type: QueryTypes.SELECT }
        )) as PlaylistPreviewRow[])
      : [];

    const previewsByPlaylist = new Map<number, Array<Record<string, unknown>>>();
    for (const row of previewRows) {
      const rawSongData = row.songData ?? row.playlistSongData;
      let songData: Record<string, unknown> | null = null;

      try {
        songData =
          typeof rawSongData === 'string'
            ? (JSON.parse(rawSongData) as Record<string, unknown>)
            : (rawSongData as Record<string, unknown> | null);
      } catch {
        songData = null;
      }

      if (!songData) continue;

      const preview = {
        id: row.playlistSongId,
        songRefId: row.songRefId,
        name:
          (typeof songData.name === 'string' && songData.name) ||
          (typeof songData.title === 'string' && songData.title) ||
          'Unknown song',
        artistNames:
          (typeof songData.subtitle === 'string' && songData.subtitle) ||
          (typeof songData.artist === 'string' && songData.artist) ||
          null,
        image: songData.image ?? null,
        addedAt: row.createdat,
      };

      const playlistPreviews = previewsByPlaylist.get(row.playlistId) ?? [];
      playlistPreviews.push(preview);
      previewsByPlaylist.set(row.playlistId, playlistPreviews);
    }

    const updatedPlaylists = playlists.map((playlist) => {
      const previewSongs = previewsByPlaylist.get(playlist.id) ?? [];
      const image = previewSongs[0]?.image ?? null;

      return {
        id: playlist.id,
        name: playlist.name,
        description: playlist.description,
        createdat: playlist.createdat,
        songCount: Number(playlist.get('songCount') ?? 0),
        image,
        previewSongs,
        // The newest song, which needn't be the first one once the playlist is reordered.
        lastAddedAt: playlist.get('lastAddedAt') ?? null,
      };
    });

    res.status(200).json({ message: 'Playlists fetched', data: updatedPlaylists });
  } catch (error) {
    failed(res, error);
  }
};

export const getPlaylistSongs = async (req: Request, res: Response): Promise<void> => {
  try {
    const playlistId = parseInt(req.query.id as string, 10);
    const userId = req.user!.userid;

    const playlist = await Playlist.findOne({ where: { id: playlistId, userId }, raw: true });
    if (!playlist) {
      res.status(404).json({ message: 'Playlist not found' });
      return;
    }

    const songs = await PlaylistSong.findAll({
      where: { playlistId },
      include: [{ model: Song, as: 'song', attributes: ['songData'] }],
      order: playlistSongOrder,
    });

    const updatedSongs = songs.map((playlistSong) => {
      const songAssoc = (playlistSong as unknown as { song?: { songData: unknown } }).song;
      const songData =
        songAssoc?.songData ??
        (typeof playlistSong.songData === 'string'
          ? JSON.parse(playlistSong.songData as string)
          : playlistSong.songData);
      return {
        id: playlistSong.id,
        playlistId: playlistSong.playlistId,
        songRefId: playlistSong.songRefId,
        songData,
        createdat: playlistSong.createdat,
      };
    });

    const playlistImage = updatedSongs[0]?.songData?.image ?? null;

    res.status(200).json({
      message: 'Playlist songs fetched',
      data: { ...playlist, image: playlistImage, songs: updatedSongs },
    });
  } catch (error) {
    failed(res, error);
  }
};
