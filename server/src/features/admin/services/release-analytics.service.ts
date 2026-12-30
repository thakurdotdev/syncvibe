import { Op, QueryTypes } from 'sequelize';
import { CRASH_EXIT_REASONS, FATAL_JS_REASON } from '@/features/diagnostics/crash-report';
import { AppUpdate } from '@/models';
import sequelize from '@/utils/sequelize';

const crashReportsOnly = `((kind = 'js' AND reason = :jsReason)
  OR (kind = 'exit' AND reason IN (:exitReasons)))`;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Ignore volatile numbers and bundle offsets. For native reports without a JS message or
// trace this groups by the OS exit type and reason, which is all the report can identify.
export const crashSignature = `md5(jsonb_build_array(kind, reason,
  regexp_replace(left(split_part(coalesce(message, ''), chr(10), 1), 180), '[0-9]+', '#', 'g'),
  CASE WHEN message IS NOT NULL THEN
    regexp_replace(left(coalesce(substring(trace from '(?m)^\\s*at (.+)$'), ''), 180),
      '[0-9]+', '#', 'g')
  ELSE '' END
)::text)`;

export const crashTime = 'coalesce(happened_at, created_at)';

interface ReleaseCounts {
  reports: number;
  affected: number;
  listeners: number;
  affectedListeners: number;
  versionedListeners: number;
}

interface CrashGroup {
  signature: string;
  kind: string;
  reason: string | null;
  reports: number;
  affected: number;
}

export const getReleaseHealth = async (now: Date) => {
  const releases = await AppUpdate.findAll({
    attributes: ['version', 'createdAt'],
    where: { cleanupTarget: null, downloadUrl: { [Op.ne]: null }, createdAt: { [Op.lte]: now } },
    order: [
      ['createdAt', 'DESC'],
      ['id', 'DESC'],
    ],
    limit: 2,
  });
  if (!releases.length) return [];
  const windowMs = Math.min(WEEK_MS, now.getTime() - releases[0]!.createdAt.getTime());
  return Promise.all(
    releases.map(async ({ version, createdAt: start }) => {
      const end = new Date(start.getTime() + windowMs);
      const replacements = {
        version,
        start,
        end,
        jsReason: FATAL_JS_REASON,
        exitReasons: CRASH_EXIT_REASONS,
      };
      const [[counts], groups] = await Promise.all([
        sequelize.query<ReleaseCounts>(
          `WITH crashes AS (
           SELECT user_id FROM app_crash_reports WHERE app_version = :version AND ${crashReportsOnly}
             AND ${crashTime} >= :start AND ${crashTime} < :end
         ), versioned_plays AS (
           SELECT "userId", "appVersion" FROM play_events WHERE platform = 'app' AND "appVersion" IS NOT NULL
             AND "startedAt" >= :start AND "startedAt" < :end AND "playedMs" > 0
         ), listeners AS (
           SELECT DISTINCT "userId" FROM versioned_plays WHERE "appVersion" = :version
         )
         SELECT (SELECT count(*)::int FROM crashes) AS reports,
           (SELECT count(DISTINCT user_id)::int FROM crashes) AS affected,
           (SELECT count(*)::int FROM listeners) AS listeners,
           (SELECT count(DISTINCT "userId")::int FROM versioned_plays) AS "versionedListeners",
           (SELECT count(*)::int FROM listeners WHERE EXISTS (
              SELECT 1 FROM crashes WHERE user_id = listeners."userId"
           )) AS "affectedListeners"`,
          { replacements, type: QueryTypes.SELECT }
        ),
        sequelize.query<CrashGroup>(
          `SELECT ${crashSignature} AS signature, kind, reason,
           count(*)::int AS reports, count(DISTINCT user_id)::int AS affected
         FROM app_crash_reports WHERE app_version = :version AND ${crashReportsOnly}
           AND ${crashTime} >= :start AND ${crashTime} < :end
         GROUP BY signature, kind, reason ORDER BY reports DESC, signature LIMIT 5`,
          { replacements, type: QueryTypes.SELECT }
        ),
      ]);
      return { version, start, end, ...counts!, groups };
    })
  );
};
