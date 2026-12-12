import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `CREATE TABLE IF NOT EXISTS assistant_access (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      everyone BOOLEAN NOT NULL DEFAULT FALSE
    )`,
    { transaction }
  );
};

export const down: MigrationStep = async ({ queryInterface, transaction }) => {
  await queryInterface.dropTable('assistant_access', { transaction });
};
