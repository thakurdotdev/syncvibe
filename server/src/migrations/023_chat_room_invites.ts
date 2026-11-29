import type { MigrationStep } from './types';

/**
 * Room invites are messages too: inviting someone to listen together leaves a card in your chat
 * with them. The type check from 019 is replaced with one that allows them.
 */
const TYPES = ['text', 'image', 'file', 'call', 'gif', 'song', 'room'];

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `ALTER TABLE chat_messages
       DROP CONSTRAINT IF EXISTS chat_messages_type_check,
       ADD CONSTRAINT chat_messages_type_check
         CHECK (type IN (${TYPES.map((type) => `'${type}'`).join(', ')}))`,
    { transaction }
  );
};

export const down: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query("DELETE FROM chat_messages WHERE type = 'room'", { transaction });
  await sequelize.query(
    `ALTER TABLE chat_messages
       DROP CONSTRAINT IF EXISTS chat_messages_type_check,
       ADD CONSTRAINT chat_messages_type_check
         CHECK (type IN ('text', 'image', 'file', 'call', 'gif', 'song'))`,
    { transaction }
  );
};
