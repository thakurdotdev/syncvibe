import type { MigrationStep } from './types';

/**
 * How each person keeps their own conversation list: chats pinned to the top (in the order they
 * were pinned), chats archived out of the way, and chats marked unread to come back to.
 */
export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `ALTER TABLE chat_members
       ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ,
       ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT FALSE,
       ADD COLUMN IF NOT EXISTS marked_unread BOOLEAN NOT NULL DEFAULT FALSE`,
    { transaction }
  );
};

export const down: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `ALTER TABLE chat_members
       DROP COLUMN IF EXISTS pinned_at,
       DROP COLUMN IF EXISTS archived,
       DROP COLUMN IF EXISTS marked_unread`,
    { transaction }
  );
};
