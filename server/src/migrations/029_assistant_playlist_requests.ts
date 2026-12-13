import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    'ALTER TABLE playlists ADD COLUMN IF NOT EXISTS assistant_request_id UUID',
    { transaction }
  );
  await sequelize.query(
    'CREATE UNIQUE INDEX IF NOT EXISTS playlists_assistant_request ON playlists ("userId", assistant_request_id) WHERE assistant_request_id IS NOT NULL',
    { transaction }
  );
};
