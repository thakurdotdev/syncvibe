import { Op, QueryTypes, fn, col } from 'sequelize';
import sequelize from '@/utils/sequelize';
import { CreatorProfile } from '@/models/creator-profile.model';
import { PlayEvent } from '@/models/index';
import { getActiveEntitlement } from '@/services/entitlement.service';

export const titles = ['Night owl', 'Playlist curator', 'On repeat', 'Room regular'];
export const options = {
  title: titles,
  theme: ['Spotlight', 'Stripes'],
  motion: ['Float', 'Pulse'],
};
export async function profileStyle(userid: number) {
  if (!(await getActiveEntitlement(userid, 'PRO'))) return { pro: false };
  const profile = await CreatorProfile.findByPk(userid);
  return {
    pro: true,
    title: profile?.get('title') ?? '',
    theme: profile?.get('theme') ?? '',
    motion: profile?.get('motion') ?? '',
  };
}

export async function profileExtras(userid: number) {
  const [style, stats] = await Promise.all([
    profileStyle(userid),
    PlayEvent.findOne({
      attributes: [
        [fn('COUNT', col('id')), 'plays'],
        [fn('COUNT', fn('DISTINCT', col('songRefId'))), 'tracks'],
        [fn('SUM', col('playedMs')), 'total'],
      ],
      where: {
        userId: userid,
        startedAt: { [Op.between]: [new Date(Date.now() - 30 * 86400000), new Date()] },
        playedMs: { [Op.gte]: 30000 },
      },
      raw: true,
    }),
  ]);
  const totals = stats as unknown as { plays: string; tracks: string; total: string | null };
  return {
    ...style,
    options,
    plays: Number(totals.plays),
    tracks: Number(totals.tracks),
    minutes: Math.round(Number(totals.total) / 60000),
  };
}

// A lost response or interrupted render should only postpone the next attempt.
export async function reserveIntro(userid: number) {
  await CreatorProfile.findOrCreate({ where: { userid } });
  const now = new Date();
  const [count] = await CreatorProfile.update(
    { reservedUntil: new Date(now.getTime() + 30000) },
    {
      where: {
        userid,
        impression: null,
        dismissal: null,
        [Op.or]: [{ reservedUntil: null }, { reservedUntil: { [Op.lte]: now } }],
      },
    }
  );
  if (count) return true;
  const seen = await CreatorProfile.findOne({
    where: {
      userid,
      [Op.or]: [{ impression: { [Op.ne]: null } }, { dismissal: { [Op.ne]: null } }],
    },
    attributes: ['userid'],
  });
  return seen ? false : null;
}

// One first interaction per account, including across simultaneous tabs and phones.
export async function recordCreatorEvent(
  userid: number,
  event: 'impression' | 'dismissal' | 'portfolio' | 'support'
) {
  await CreatorProfile.findOrCreate({ where: { userid } });
  const [count] = await CreatorProfile.update(
    { [event]: new Date() },
    { where: { userid, [event]: null } }
  );
  return count === 1;
}

// Count accounts with a paid order placed in the week following their first support click.
export async function creatorReport() {
  const [report] = await sequelize.query(
    `SELECT count(impression) AS impressions, count(dismissal) AS dismissals,
 count(portfolio) AS "portfolioClicks", count(support) AS "supportClicks",
 count(*) FILTER (WHERE EXISTS (SELECT 1 FROM payments p WHERE p.userid=c.userid AND p.status='PAID'
 AND p."createdAt" >= c.support AND p."createdAt" < c.support + interval '7 days')) AS conversions
 FROM creator_profiles c`,
    { type: QueryTypes.SELECT }
  );
  return report;
}
