import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `
    CREATE TABLE IF NOT EXISTS song_themes (
      song_id text PRIMARY KEY,
      lyrics_at timestamptz NOT NULL,
      version text NOT NULL,
      themes text[] NOT NULL,
      embedding real[]
    );
    CREATE INDEX IF NOT EXISTS song_themes_lookup ON song_themes USING gin (themes);
  `,
    { transaction }
  );
};
