import { literal } from 'sequelize';
import type { ActivityPlatform } from '@/features/auth/device';

export type UserActivity = { at: string; platform: ActivityPlatform | null };

// Only pull the latest indexed row from each source. Select the time and platform together,
// so a newer event with an unknown platform cannot borrow the previous event's platform.
const latestActivity = `(
  SELECT to_jsonb(activity)
  FROM (
    (SELECT "startedAt" AS at, platform, 1 AS priority FROM play_events
      WHERE "userId" = "User".userid AND "startedAt" <= NOW()
      ORDER BY "startedAt" DESC, id DESC LIMIT 1)
    UNION ALL
    (SELECT created_at, platform, 2 FROM chat_messages
      WHERE sender_id = "User".userid AND type <> 'call'
      ORDER BY created_at DESC, id DESC LIMIT 1)
    UNION ALL
    (SELECT "createdAt", platform, 3 FROM loginlogs
      WHERE userid = "User".userid AND "createdAt" IS NOT NULL
      ORDER BY "createdAt" DESC, loginlogid DESC LIMIT 1)
    UNION ALL
    SELECT "User"."lastLogin", NULL, 4
  ) AS activity
  WHERE activity.at IS NOT NULL
  ORDER BY activity.at DESC, activity.priority
  LIMIT 1
)`;

export const activityAttribute = literal(latestActivity);
export const activityAt = literal(`CAST(${latestActivity}->>'at' AS timestamptz)`);
export const activityPlatformFilter = literal(`${latestActivity}->>'platform'`);
