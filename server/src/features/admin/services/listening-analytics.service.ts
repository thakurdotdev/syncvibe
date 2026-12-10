import { QueryTypes } from 'sequelize';
import sequelize from '@/utils/sequelize';

interface Activation {
  signups: number;
  activated: number;
  eligibleToReturn: number;
  returned: number;
}

export const getActivation = async (start: Date, end: Date): Promise<Activation> => {
  const [result] = await sequelize.query<Activation>(
    `WITH cohort AS (
       SELECT userid, "createdAt" AS joined_at
       FROM users
       WHERE NOT "isDeleted" AND "createdAt" >= CAST(:start AS timestamptz) - INTERVAL '168 hours'
         AND "createdAt" <= CAST(:end AS timestamptz) - INTERVAL '24 hours'
     ), activated AS (
       SELECT joined_at, userid, (
         SELECT "startedAt" FROM play_events
         WHERE "userId" = userid AND "startedAt" >= joined_at
           AND "startedAt" < joined_at + INTERVAL '24 hours' AND "playedMs" >= 30000
         ORDER BY "startedAt" LIMIT 1
       ) AS first_listen
       FROM cohort
     ), eligible AS (
       SELECT * FROM activated WHERE first_listen IS NOT NULL
         AND joined_at >= CAST(:start AS timestamptz) - INTERVAL '168 hours'
         AND joined_at <= CAST(:end AS timestamptz) - INTERVAL '168 hours'
     )
     SELECT
       (SELECT count(*)::int FROM cohort WHERE joined_at >= CAST(:start AS timestamptz) - INTERVAL '24 hours') AS signups,
       (SELECT count(*)::int FROM activated WHERE first_listen IS NOT NULL
         AND joined_at >= CAST(:start AS timestamptz) - INTERVAL '24 hours') AS activated,
       (SELECT count(*)::int FROM eligible) AS "eligibleToReturn",
       (SELECT count(*)::int FROM eligible WHERE EXISTS (
          SELECT 1 FROM play_events WHERE "userId" = eligible.userid
            AND "startedAt" >= (date_trunc('day', first_listen AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
              + INTERVAL '24 hours'
            AND "startedAt" < joined_at + INTERVAL '168 hours' AND "playedMs" >= 30000
       )) AS returned`,
    { replacements: { start, end }, type: QueryTypes.SELECT }
  );
  return result!;
};

interface ListeningBreakdown {
  platform: 'app' | 'web';
  source: 'direct' | 'queue' | 'recommendation' | 'resume' | null;
  plays: number;
  listeners: number;
  medianMinutes: number;
  quickSkips: number;
  errors: number;
}

export const getListeningQuality = (start: Date, end: Date): Promise<ListeningBreakdown[]> =>
  sequelize.query<ListeningBreakdown>(
    `WITH per_listener AS (
       SELECT GROUPING(source) AS platform_total, platform, source, "userId",
         sum("playedMs") AS played_ms,
         count(*) AS plays,
         count(*) FILTER (WHERE "endReason" = 'next' AND "playedMs" < 30000) AS skips,
         count(*) FILTER (WHERE "endReason" = 'error') AS errors
       FROM play_events
       WHERE "startedAt" >= :start AND "startedAt" < :end
       GROUP BY GROUPING SETS ((platform, "userId"), (platform, source, "userId"))
     )
     SELECT platform, source, count(*) FILTER (WHERE played_ms > 0)::int AS listeners,
       coalesce(percentile_cont(0.5) WITHIN GROUP (ORDER BY played_ms / 60000.0)
         FILTER (WHERE played_ms > 0), 0) AS "medianMinutes",
       sum(plays)::int AS plays, sum(skips)::int AS "quickSkips", sum(errors)::int AS errors
     FROM per_listener
     GROUP BY platform, source, platform_total
     ORDER BY platform, platform_total DESC, source`,
    { replacements: { start, end }, type: QueryTypes.SELECT }
  );
