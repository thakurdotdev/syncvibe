import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `CREATE TABLE IF NOT EXISTS creator_profiles (
 userid integer PRIMARY KEY REFERENCES users(userid) ON DELETE CASCADE,
 title varchar(32), impression timestamptz, dismissal timestamptz,
 portfolio timestamptz, support timestamptz
 )`,
    { transaction }
  );
};
