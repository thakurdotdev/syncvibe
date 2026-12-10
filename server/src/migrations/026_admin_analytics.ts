import type { MigrationStep } from './types';

export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `ALTER TABLE users
       ADD COLUMN IF NOT EXISTS "signupMethod" VARCHAR(16),
       ADD COLUMN IF NOT EXISTS "signupPlatform" VARCHAR(8);
     ALTER TABLE loginlogs ADD COLUMN IF NOT EXISTS platform VARCHAR(8);
     ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS platform VARCHAR(8);
     ALTER TABLE play_events ADD COLUMN IF NOT EXISTS "appVersion" VARCHAR(20);
     CREATE INDEX IF NOT EXISTS admin_loginlogs_latest ON loginlogs (userid, "createdAt" DESC);
     CREATE INDEX IF NOT EXISTS admin_chat_latest ON chat_messages (sender_id, created_at DESC)
       WHERE type <> 'call';
     CREATE INDEX IF NOT EXISTS admin_play_events_started ON play_events ("startedAt");
     CREATE INDEX IF NOT EXISTS admin_crashes_by_version_time
       ON app_crash_reports (app_version, coalesce(happened_at, created_at));
     CREATE TABLE IF NOT EXISTS admin_room_creations (
       room_id TEXT PRIMARY KEY,
       created_at TIMESTAMPTZ NOT NULL
     );
     CREATE TABLE IF NOT EXISTS admin_room_listening (
       room_id TEXT NOT NULL,
       day DATE NOT NULL,
       roster TEXT NOT NULL,
       PRIMARY KEY (room_id, day, roster)
     );
     CREATE INDEX IF NOT EXISTS admin_room_creations_date ON admin_room_creations (created_at);
     CREATE INDEX IF NOT EXISTS admin_room_listening_day ON admin_room_listening (day);`,
    { transaction }
  );
};

export const down: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `DROP TABLE IF EXISTS admin_room_listening, admin_room_creations;
     DROP INDEX IF EXISTS admin_loginlogs_latest, admin_chat_latest, admin_play_events_started,
       admin_crashes_by_version_time;
     ALTER TABLE play_events DROP COLUMN IF EXISTS "appVersion";
     ALTER TABLE chat_messages DROP COLUMN IF EXISTS platform;
     ALTER TABLE loginlogs DROP COLUMN IF EXISTS platform;
     ALTER TABLE users DROP COLUMN IF EXISTS "signupMethod", DROP COLUMN IF EXISTS "signupPlatform";`,
    { transaction }
  );
};
