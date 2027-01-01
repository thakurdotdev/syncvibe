import type { MigrationStep } from './types';
export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `ALTER TABLE creator_profiles ADD COLUMN IF NOT EXISTS theme varchar(24), ADD COLUMN IF NOT EXISTS motion varchar(24);
 ALTER TABLE app_feedback ADD COLUMN IF NOT EXISTS support_user_id integer REFERENCES users(userid) ON DELETE CASCADE;`,
    { transaction }
  );
};
