import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  // Expression indexes cover existing rows and follow corrections, including reports of bad lyrics.
  await sequelize.query(
    String.raw`
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
    CREATE OR REPLACE FUNCTION music_words_v1(value text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
      SELECT translate(regexp_replace(lower(normalize(value, NFKC)),
        '([क-ह])(?=[क-ह])', '\1a', 'g'),
        'अआइईउऊएऐओऔकखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसहािीुूेैोौंँ्',
        'aaiiuueeookkggnccjjnttddnttddnpfbbmyrlvssshaiiuueeoonn')
    $$;
    CREATE OR REPLACE FUNCTION music_lyrics_v1(lines jsonb, plain text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
      SELECT music_words_v1(coalesce(
        (SELECT string_agg(line->>'text', ' ' ORDER BY n)
         FROM jsonb_array_elements(CASE WHEN jsonb_typeof(lines)='array' THEN lines END) WITH ORDINALITY AS l(line,n)), plain, ''))
    $$;
    CREATE INDEX IF NOT EXISTS music_lyrics_words ON song_lyrics USING gin
      (music_lyrics_v1(lines,plain_text) gin_trgm_ops) WHERE kind <> 'none';
    CREATE INDEX IF NOT EXISTS music_catalog_words ON songs USING gin
      (music_words_v1(coalesce(name,'') || ' ' || coalesce("artistNames",'') || ' ' || coalesce("albumName",'')) gin_trgm_ops);
  `,
    { transaction }
  );
};
