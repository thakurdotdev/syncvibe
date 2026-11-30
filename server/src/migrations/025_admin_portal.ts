import type { MigrationStep } from './types';

/**
 * The admin portal: an account can be suspended (until a date, or until lifted), and every
 * action taken from the portal is recorded.
 *
 * `users` keeps its camelCase column names. `admin_audit_log.target_user_id` has no foreign key,
 * so the record of an account outlives the account.
 */
export const up: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query(
    `ALTER TABLE users
       ADD COLUMN IF NOT EXISTS "suspendedAt"    TIMESTAMPTZ,
       -- Null while suspended means until someone lifts it.
       ADD COLUMN IF NOT EXISTS "suspendedUntil" TIMESTAMPTZ,
       ADD COLUMN IF NOT EXISTS "suspendReason"  TEXT`,
    { transaction }
  );

  await sequelize.query(
    `CREATE TABLE IF NOT EXISTS admin_audit_log (
       id              SERIAL PRIMARY KEY,
       actor_id        INTEGER REFERENCES users (userid) ON DELETE SET NULL,
       action          TEXT NOT NULL,
       target_user_id  INTEGER,
       -- Name and username when it happened, still readable once the account is gone.
       target_label    TEXT,
       reason          TEXT,
       details         JSONB,
       ip_address      TEXT,
       created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
     )`,
    { transaction }
  );
  await sequelize.query(
    'CREATE INDEX IF NOT EXISTS admin_audit_log_created_at ON admin_audit_log (created_at DESC)',
    { transaction }
  );
  await sequelize.query(
    `CREATE INDEX IF NOT EXISTS admin_audit_log_target
       ON admin_audit_log (target_user_id, created_at DESC)`,
    { transaction }
  );
};

export const down: MigrationStep = async ({ sequelize, transaction }) => {
  await sequelize.query('DROP TABLE IF EXISTS admin_audit_log', { transaction });
  await sequelize.query(
    `ALTER TABLE users
       DROP COLUMN IF EXISTS "suspendedAt",
       DROP COLUMN IF EXISTS "suspendedUntil",
       DROP COLUMN IF EXISTS "suspendReason"`,
    { transaction }
  );
};
