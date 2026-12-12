import { Op, type OrderItem, type Transaction } from 'sequelize';
import Song from '@/models/music/song.model';
import sequelize from '@/utils/sequelize';

// SET LOCAL keeps the normal search threshold off other requests in the pool.
export function withTrigrams<T>(read: (transaction: Transaction) => Promise<T>) {
  return sequelize.transaction(async (transaction) => {
    await sequelize.query('SET LOCAL pg_trgm.similarity_threshold = 0.15', { transaction });
    return read(transaction);
  });
}

// Use % for index retrieval. Only score candidates. For playback, a matching
// album or credit is not evidence that the title itself matched.
export function catalogMatch(scope: 'all' | 'title', query = '') {
  const term = scope === 'title' ? ':title' : sequelize.escape(query);
  const columns =
    scope === 'title'
      ? ['s.name']
      : ['"Song"."name"', '"Song"."artistNames"', '"Song"."albumName"'];
  return {
    predicate: columns.map((column) => column + ' % ' + term).join(' OR '),
    score:
      'GREATEST(' +
      columns.map((column) => 'similarity(' + column + ', ' + term + ')').join(', ') +
      ')',
  };
}

export function searchCatalog(
  q: string,
  limit: number,
  offset: number,
  mode: 'normal' | 'assistant' = 'normal'
) {
  return withTrigrams((transaction) => {
    const match = catalogMatch('all', q);
    const assistant = mode === 'assistant';
    const score = sequelize.literal(match.score);
    const conditions = [sequelize.literal('(' + match.predicate + ')')];
    const order: OrderItem[] = [
      [score, 'DESC'],
      ['id', 'ASC'],
    ];
    if (assistant) {
      conditions.push(
        sequelize.literal(`"Song"."songData" #>> '{download_url,0,link}' IS NOT NULL`)
      );
      // Prefer strong title candidates over incidental credits before paging.
      // Autoplay separately verifies the actual track name.
      const titleScore = `similarity("Song"."name", ${sequelize.escape(q)})`;
      order.unshift([
        sequelize.literal(`CASE WHEN ${titleScore} >= 0.55 THEN ${titleScore} ELSE 0 END`),
        'DESC',
      ]);
    }
    return Song.findAll({
      where: { [Op.and]: conditions },
      order,
      limit,
      offset,
      attributes: { include: [[score, 'similarityScore']] },
      transaction,
    });
  });
}
