// Keyset pagination keeps both the worker and the database bounded during the backfill.
import { Op, literal, QueryTypes } from 'sequelize';
import { cleanTitle } from '../features/music/services/play-next.scoring';
import Song from '@/models/music/song.model';
import sequelize from '@/utils/sequelize';

async function page() {
  const [, , direction, value] = process.argv;
  const cursor = Number(value);
  if (
    !Number.isSafeInteger(cursor) ||
    cursor < 0 ||
    !['new', 'older', 'titles', 'priority'].includes(direction ?? '')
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
  // Combine both signals in one bounded aggregate. No listener identifiers leave Postgres.
  const priority =
    direction === 'priority'
      ? await sequelize.query<{ id: number }>(
          `
    SELECT id FROM (
      SELECT "songRefId" AS id, SUM(LEAST(20,GREATEST(0,"playedCount"-COALESCE("skipCount",0)))) AS points
      FROM history_songs GROUP BY "songRefId"
      UNION ALL
      SELECT song_ref_id AS id, COUNT(*) * 10 AS points FROM song_likes GROUP BY song_ref_id
    ) AS signals GROUP BY id HAVING SUM(points)>=2
    ORDER BY SUM(points) DESC, id DESC LIMIT 2000
  `,
          { type: QueryTypes.SELECT }
        )
      : null;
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
    where: priority
      ? { id: { [Op.in]: priority.map((x) => x.id) } }
      : { id: { [newer ? Op.gt : Op.lt]: cursor } },
    order: [['id', newer ? 'ASC' : 'DESC']],
    limit: priority ? 2000 : 100,
    raw: true,
  });
  if (priority) {
    const rank = new Map(priority.map((x, i) => [x.id, i]));
    rows.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  }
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
