import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    'ALTER TABLE creator_profiles ADD COLUMN IF NOT EXISTS "reservedUntil" timestamptz',
    { transaction }
  );
};
