import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query('ALTER TABLE app_updates ADD COLUMN IF NOT EXISTS cleanup_target TEXT', {
    transaction,
  });
};
