import assert from 'node:assert/strict';
import { it } from 'node:test';
import { resolveMusic } from './resolve.logic';

// Exercise the real resolver and selection filters, replacing only database reads.
it('plays Tinku Jia instead of Ye Dil Deewana even when Tinku Jiya appears in credits', async (t) => {
  const originalUrl = process.env.DATABASE_URL;
  t.after(() => {
    if (originalUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalUrl;
  });
  process.env.DATABASE_URL = 'postgres://localhost/assistant_test';
  const { default: db } = await import('@/utils/sequelize');
  const { selectMusic } = await import('./select.service');
  const wrong = {
    id: 'wrong',
    name: 'Ye Dil Deewana',
    artist_map: { artists: [{ role: 'lyricist', name: 'Tinku Jiya' }] },
  };
  const track = { id: 'original', name: 'Tinku Jia' };
  const remix = { id: 'remix', name: 'Tinku Jia (Remix)' };
  const profile = async () => ({
    listens: [{ songId: track.id, playedCount: 1, lastPlayedAt: new Date() }],
    dislikes: { artistIds: new Set(), songIds: new Set(), titles: new Set() },
  });
  const select = (filters, match) => selectMusic(1, filters, match, profile);
  let rows = [wrong, remix, track];
  const queries = [];
  t.mock.method(db, 'transaction', async (read) => read({}));
  t.mock.method(db, 'query', async (_sql, { replacements }) => {
    if (_sql.startsWith('SET LOCAL')) return [];
    if (replacements.title) assert.match(_sql, /s\.name % :title/);
    queries.push(replacements);
    return rows.map((songData) => ({ songData }));
  });
  for (const text of ['play Tinku Jiya song', 'play Tinku Jia', 'play the song Tinku Jiya']) {
    const result = await resolveMusic(text, select);
    assert.deepEqual(result?.songs, [track], text);
    assert.match(queries.at(-1).title, /^Tinku Jiy?a$/i);
  }
  assert.equal(queries.length, 3);
  rows = [wrong, { id: 'partial', name: 'Tinku Jiya Another Song' }];
  assert.deepEqual((await resolveMusic('play Tinku Jiya song', select))?.songs, []);
  // Restrict the pool before privacy-sensitive metadata is serialized.
  const blocked = {
    ...track,
    id: 'blocked',
    artist_map: { primary_artists: [{ id: 'blocked-artist', name: 'Blocked' }] },
  };
  const disliked = { ...track, id: 'disliked' };
  rows = [wrong, blocked, disliked, track, remix];
  const restricted = async () => ({
    ...(await profile()),
    dislikes: {
      artistIds: new Set(['blocked-artist']),
      songIds: new Set(['disliked']),
      titles: new Set(),
    },
  });
  let shortlist = [];
  const picked = await selectMusic(
    1,
    { artists: [], title: 'Tinku Jiya', limit: 1 },
    undefined,
    restricted,
    async (songs) => {
      shortlist = songs;
      return [songs[0]];
    }
  );
  assert.deepEqual(shortlist, [track, remix]);
  assert.deepEqual(picked, [track]);
  const ghazal = {
    id: 'ghazal',
    name: 'Hoshwalon Ko Khabar Kya',
    artist_map: { primary_artists: [{ name: 'Jagjit Singh' }] },
  };
  rows = [ghazal];
  assert.deepEqual((await resolveMusic('play Jagjit Singh song', select))?.songs, [ghazal]);
});
