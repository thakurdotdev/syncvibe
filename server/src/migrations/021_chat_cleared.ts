import type { MigrationStep } from './types';

/**
 * Deleting a chat for yourself: everything up to this message is gone from your devices and your
 * list, while the other person keeps their copy. The chat comes back with the next message.
 */
export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    'ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS cleared_message_id BIGINT NOT NULL DEFAULT 0',
    { transaction }
  );
};

export const down: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query('ALTER TABLE chat_members DROP COLUMN IF EXISTS cleared_message_id', {
    transaction,
  });
};
