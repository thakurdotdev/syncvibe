import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `
 CREATE TABLE IF NOT EXISTS billing_settings (
 id integer PRIMARY KEY CHECK(id=1), mode text NOT NULL DEFAULT 'test' CHECK(mode IN ('test','live')),
 amount integer NOT NULL DEFAULT 29900 CHECK(amount BETWEEN 100 AND 10000000),
 enabled boolean NOT NULL DEFAULT true, credentials text, revision integer NOT NULL DEFAULT 1
 );
 INSERT INTO billing_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
 ALTER TABLE payments ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'test';
 CREATE UNIQUE INDEX IF NOT EXISTS unique_live_pro ON user_entitlements(userid,planid) WHERE status='LIVE_ACTIVE';
 `,
    { transaction }
  );
};
