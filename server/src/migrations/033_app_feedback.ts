import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `
 CREATE TABLE IF NOT EXISTS app_feedback (
 id serial PRIMARY KEY,
 kind text NOT NULL CHECK (kind IN ('idea','bug')),
 message varchar(2000) NOT NULL,
 app_version varchar(32) NOT NULL,
 reviewed boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
 );
 ALTER TABLE app_feedback ADD COLUMN IF NOT EXISTS details jsonb;
 CREATE INDEX IF NOT EXISTS app_feedback_inbox ON app_feedback(reviewed,id DESC);
 `,
    { transaction }
  );
};
