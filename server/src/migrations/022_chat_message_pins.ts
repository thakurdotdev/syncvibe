import type { MigrationStep } from './types';

/**
 * Pinned messages: up to three per conversation, shown to both people at the top of the chat.
 * Whoever pinned it is kept so the chat can say so.
 */
export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `ALTER TABLE chat_messages
       ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ,
       ADD COLUMN IF NOT EXISTS pinned_by INTEGER REFERENCES users (userid) ON DELETE SET NULL`,
    { transaction }
  );
  await sequelize.query(
    `CREATE INDEX IF NOT EXISTS chat_messages_pinned
       ON chat_messages (conversation_id, pinned_at DESC) WHERE pinned_at IS NOT NULL`,
    { transaction }
  );
};

export const down: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query('DROP INDEX IF EXISTS chat_messages_pinned', { transaction });
  await sequelize.query(
    'ALTER TABLE chat_messages DROP COLUMN IF EXISTS pinned_at, DROP COLUMN IF EXISTS pinned_by',
    { transaction }
  );
};
