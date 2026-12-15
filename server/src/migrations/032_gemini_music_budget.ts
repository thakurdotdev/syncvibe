import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `
    CREATE TABLE IF NOT EXISTS music_embedding_budget (
      provider text PRIMARY KEY,
      quota_day date NOT NULL,
      attempts integer NOT NULL DEFAULT 0,
      retry_at timestamptz NOT NULL DEFAULT now(),
      anchors jsonb NOT NULL DEFAULT '{}'
    );
    INSERT INTO music_embedding_budget(provider,quota_day)
    VALUES ('gemini',(now() AT TIME ZONE 'America/Los_Angeles')::date)
    ON CONFLICT DO NOTHING;
  `,
    { transaction }
  );
};
