import { hinglish } from './hinglish.logic';
import { QueryTypes } from 'sequelize';
import sequelize from '@/utils/sequelize';
import {
  SEARCH_WINDOW,
  lyricQueries,
  matchLyric,
  words,
  type Candidate,
  type SearchSong,
} from './search.logic';
import type { LyricLine } from '@/models/music/song-lyrics.model';

const document = `music_words_v1(coalesce(name,'') || ' ' || coalesce("artistNames",'') || ' ' || coalesce("albumName",''))`;
const lyrics = 'music_lyrics_v1(lines,plain_text)';

// Use the indexed word-similarity operator for retrieval. Verify word order and timestamps
// only on a bounded shortlist, since a trigram match alone can span unrelated verses.
export async function localCandidates(query: string, limit: number): Promise<Candidate[]> {
  const q = words(query);
  if (!q) return [];
  // Rank complete windows so fetching a deeper page cannot reshuffle the previous one.
  const take = Math.ceil(limit / SEARCH_WINDOW) * SEARCH_WINDOW;
  const terms = q.split(' ');
  const phrase = terms.length >= 2 && q.length >= 7;
  // Artist and title can be far apart or reversed. Require both before the shortlist
  // fills with other tracks by the same singer. Only placeholders go into the SQL.
  const split = terms.length >= 2 && terms.length <= 4 && terms.some((t) => t.length >= 3);
  const allTerms = split
    ? terms.map((_, i) => `${document} %> $term${i}`).join(' AND ')
    : 'FALSE::boolean';
  const bindings = Object.fromEntries(terms.map((term, i) => ['term' + i, term]));
  return sequelize.transaction(async (transaction) => {
    await sequelize.query('SET LOCAL pg_trgm.word_similarity_threshold = 0.44', { transaction });
    const options = {
      transaction,
      type: QueryTypes.SELECT as const,
      bind: { q, limit: take, ...bindings },
    };
    const rows = await sequelize.query<Candidate>(
      `
      SELECT "songData" AS song, "artistNames" FROM songs
      WHERE ${document} %> $q OR (${allTerms})
      ORDER BY (lower(name)=$q) DESC NULLS LAST, (${allTerms}) DESC, word_similarity($q,${document}) DESC,
        similarity(name,$q) DESC NULLS LAST, id LIMIT $limit`,
      options
    );
    rows.forEach((row, i) => {
      row.window = Math.floor(i / SEARCH_WINDOW);
    });
    if (!phrase) return rows;
    await sequelize.query('SET LOCAL pg_trgm.word_similarity_threshold = 0.58', { transaction });
    const variants = lyricQueries(query);
    const displayRoman = /[a-z]/i.test(query) && !/[क-ह]/u.test(query);
    const romanQuery = words(hinglish(query));
    const keys = variants.map((_, i) => '$lyric' + i);
    const hits = await sequelize.query<{
      song: SearchSong;
      lines: LyricLine[] | null;
      plain_text: string | null;
    }>(
      `
      SELECT s."songData" AS song, l.lines, l.plain_text FROM song_lyrics l
      JOIN songs s ON s."songId"=l.song_id
      WHERE l.kind <> 'none' AND (${keys.map((key) => lyrics + ' %> ' + key).join(' OR ')})
      ORDER BY greatest(${keys.map((key) => 'word_similarity(' + key + ',' + lyrics + ')').join(',')}) DESC,l.song_id LIMIT 40`,
      {
        ...options,
        bind: {
          ...options.bind,
          ...Object.fromEntries(variants.map((value, i) => ['lyric' + i, value])),
        },
      }
    );
    return [
      ...rows,
      ...hits.flatMap(({ song, lines, plain_text }) => {
        const match =
          matchLyric(q, lines, plain_text) ??
          (romanQuery !== q ? matchLyric(romanQuery, lines, plain_text) : undefined);
        if (!match) return [];
        if (displayRoman) {
          match.text = hinglish(match.text);
          if (match.before) match.before = hinglish(match.before);
          if (match.after) match.after = hinglish(match.after);
        }
        return [{ song, match }];
      }),
    ];
  });
}
