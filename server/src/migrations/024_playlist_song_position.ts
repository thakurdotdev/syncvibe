import type { MigrationStep } from './types';

/**
 * The order of the songs on your own playlists. Empty until you reorder one: those songs, and
 * songs added after, come first, newest first, as playlists have always been listed.
 */
export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query('ALTER TABLE playlist_songs ADD COLUMN IF NOT EXISTS position INTEGER', {
    transaction,
  });
};

export const down: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query('ALTER TABLE playlist_songs DROP COLUMN IF EXISTS position', {
    transaction,
  });
};
