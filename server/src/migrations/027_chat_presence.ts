import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `CREATE TABLE IF NOT EXISTS chat_presence (
       user_id INTEGER PRIMARY KEY REFERENCES users (userid) ON DELETE CASCADE,
       last_seen_at TIMESTAMPTZ NOT NULL
     )`,
    { transaction }
  );
};

export const down: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query('DROP TABLE IF EXISTS chat_presence', { transaction });
};
