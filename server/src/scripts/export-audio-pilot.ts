import { writeFile } from 'node:fs/promises';
import { Op } from 'sequelize';
import { Song } from '@/models/index';
import sequelize from '@/utils/sequelize';

async function main() {
  const output = process.argv[2];
  if (!output) throw new Error('Supply an unused output path');
  const songs = await Song.findAll({
    attributes: ['songId', 'songData', 'duration', 'language'],
    where: { duration: { [Op.between]: [45, 720] } },
    order: [
      [
        sequelize.literal(`CASE WHEN "songData"->>'play_count' ~ '^[0-9]+$'
        THEN ("songData"->>'play_count')::numeric ELSE 0 END`),
        'DESC',
      ],
      ['songId', 'ASC'],
    ],
    limit: 1000,
    raw: true,
  });
  const rows = songs.flatMap(({ songId, songData, duration, language }) => {
    const links = songData?.download_url;
    const url = Array.isArray(links) && links.find((item) => item?.quality === '96kbps')?.link;
    return language && typeof url === 'string' && url.startsWith('https://aac.saavncdn.com/')
      ? [{ id: songId, language: language.toLowerCase().trim(), duration, url }]
      : [];
  });
  await writeFile(output, JSON.stringify(rows), { flag: 'wx', mode: 0o600 });
  console.log('Exported tracks', rows.length);
}

main()
  .catch(() => {
    console.error('Audio export failed. Check the database and output path.');
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
