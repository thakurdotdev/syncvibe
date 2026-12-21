// Keyset pagination keeps both the worker and the database bounded during the backfill.
import { Op, literal } from 'sequelize';
import { cleanTitle } from '../features/music/services/play-next.scoring';
import Song from '@/models/music/song.model';
import sequelize from '@/utils/sequelize';

async function page() {
  const [, , direction, value] = process.argv;
  const cursor = Number(value);
  if (
    !Number.isSafeInteger(cursor) ||
    cursor < 0 ||
    !['new', 'older', 'titles'].includes(direction ?? '')
  )
    throw Error();
  if (direction === 'titles') {
    const songs = await Song.findAll({
      attributes: ['id', 'songId', 'name'],
      where: { id: { [Op.gt]: cursor } },
      order: [['id', 'ASC']],
      limit: 5000,
      raw: true,
    });
    process.stdout.write(
      JSON.stringify(
        songs.map((row) => ({ cursor: row.id, id: row.songId, title: cleanTitle(row.name || '') }))
      )
    );
    return;
  }
  const newer = direction === 'new';
  const rows = await Song.findAll({
    attributes: [
      'id',
      'songId',
      'language',
      'duration',
      'name',
      [literal(`"songData"->'download_url'`), 'links'],
    ],
    where: { id: { [newer ? Op.gt : Op.lt]: cursor } },
    order: [['id', newer ? 'ASC' : 'DESC']],
    limit: 100,
    raw: true,
  });
  const data = rows.map((row) => {
    const links = (row as unknown as { links?: { quality?: string; link?: string }[] }).links;
    const url = Array.isArray(links)
      ? ['96kbps', '160kbps', '48kbps', '320kbps', '12kbps']
          .map((q) => links.find((l) => l?.quality === q)?.link)
          .find((link) => typeof link === 'string' && link.startsWith('https://aac.saavncdn.com/'))
      : undefined;
    return {
      title: cleanTitle(row.name || ''),
      cursor: row.id,
      id: row.songId,
      language: row.language?.trim().toLowerCase(),
      duration: row.duration,
      url,
    };
  });
  process.stdout.write(JSON.stringify(data));
}
page()
  .catch(() => {
    console.error('Audio catalog read failed');
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
