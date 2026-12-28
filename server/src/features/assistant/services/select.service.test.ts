import assert from 'node:assert/strict';
import { it } from 'node:test';
import { AmbiguousTrack, resolveMusic } from './resolve.logic';

// Exercise the real resolver and selection filters, replacing only database reads.
it('plays Tinku Jia instead of Ye Dil Deewana even when Tinku Jiya appears in credits', async (t) => {
  const originalUrl = process.env.DATABASE_URL;
  t.after(() => {
    if (originalUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalUrl;
  });
  process.env.DATABASE_URL = 'postgres://localhost/assistant_test';
  const { default: db } = await import('@/utils/sequelize');
  const { selectMusic, musicSelector } = await import('./select.service');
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
    if (replacements.candidateIds) assert.match(_sql, /s\."songId" IN \(:candidateIds\)/);
    else if (replacements.title) assert.match(_sql, /s\.name % :title/);
    if (replacements.album && !replacements.candidateIds) {
      assert.match(_sql, /lower\(s."albumName"\) = lower\(:album\)/);
      assert.match(_sql, /song_likes l WHERE l.song_ref_id = s.id AND l.user_id = :userId/);
    }
    queries.push(replacements);
    return rows.map((songData) => ({ songData, albumName: songData.albumName }));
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
  const review = new WeakMap();
  const request = { artists: [], title: 'Tinku Jiya', limit: 1 };
  const lookup = musicSelector(1, async () => [], [], restricted, review);
  assert.deepEqual(await lookup(request), []);
  assert.deepEqual(review.get(request), [track, remix]);
  assert.equal(review.get({ ...request }), undefined);

  const alternate = {
    id: 'eligible',
    name: 'Channa Mereya',
    artist_map: { primary_artists: [{ id: 'artist', name: 'Arijit Singh' }] },
  };
  const spoken = () =>
    selectMusic(
      1,
      { artists: ['Arijit Singh'], title: 'Chana Meriya', limit: 1 },
      undefined,
      restricted,
      async () => assert.fail('No external ranking needed'),
      ['channa mereya']
    );
  rows = [
    { ...alternate, id: 'disliked' },
    {
      ...alternate,
      id: 'blocked',
      artist_map: { primary_artists: [{ id: 'blocked-artist', name: 'Arijit Singh' }] },
    },
    {
      ...alternate,
      id: 'other-singer',
      artist_map: { primary_artists: [{ id: 'other', name: 'Someone Else' }] },
    },
  ];
  assert.deepEqual(await spoken(), []);
  rows.push(alternate);
  assert.deepEqual(await spoken(), [alternate]);
  const second = { ...alternate, id: 'second' };
  rows.push(second);
  const neural = (album?: string) =>
    selectMusic(
      1,
      {
        artists: ['Arijit Singh'],
        title: 'Chana Meriya',
        limit: 1,
        album,
        candidateIds: ['blocked', 'disliked', 'other-singer', 'missing', 'second', 'eligible'],
      },
      undefined,
      restricted
    );
  assert.deepEqual(await neural(), [second, alternate]);
  rows = rows.map((row) => ({ ...row, albumName: row.id === 'eligible' ? 'Horizon' : 'Horizons' }));
  assert.deepEqual(
    (await neural('Horizon')).map((song) => song.id),
    ['eligible']
  );
  const ghazal = {
    id: 'ghazal',
    name: 'Hoshwalon Ko Khabar Kya',
    artist_map: { primary_artists: [{ name: 'Jagjit Singh' }] },
  };
  rows = [ghazal];
  assert.deepEqual((await resolveMusic('play Jagjit Singh song', select))?.songs, [ghazal]);
  const recording = (id, name, role) => ({
    id,
    name: 'Hanuman Chalisa',
    artist_map: { artists: [{ name, role }] },
  });
  const requested = { ...recording('hari', 'Hariharan', 'singer'), name: 'Shree Hanuman Chalisa' };
  rows = [
    recording('partial', 'Hariharan Kumar', 'singer'),
    recording('credit', 'Hariharan', 'lyricist'),
    requested,
  ];
  const command = 'play hanuman chalisha by hariharan';
  assert.deepEqual((await resolveMusic(command, select))?.songs, [requested]);
  assert.deepEqual(queries.at(-1).artists, ['hariharan']);
  const secondRelease = { ...requested, id: 'compilation' };
  rows.push(secondRelease);
  const cold = (filters) =>
    selectMusic(1, filters, undefined, profile, async () =>
      assert.fail('verified releases need no model tie-break')
    );
  assert.deepEqual((await resolveMusic(command, cold))?.songs, [requested]);
  rows.splice(-2);
  assert.deepEqual((await resolveMusic(command, select))?.songs, []);
  rows = [recording('other', 'Another', 'singer'), requested];
  const personal = async () => ({
    ...(await profile()),
    listens: [{ songId: 'hari', liked: true, playedCount: 0, skipCount: 0, completionRate: 0 }],
  });
  assert.deepEqual(
    await selectMusic(
      1,
      { title: 'Hanuman Chalisa', artists: [], limit: 1 },
      undefined,
      personal,
      async () => [rows[0]]
    ),
    [requested]
  );

  const history = (songId, age, skips = 0) => ({
    songId,
    playedCount: 5,
    totalPlayTime: 800,
    skipCount: skips,
    completionRate: 90,
    lastPlayedAt: new Date(Date.now() - age * 86400000),
  });
  const chooseFor = (listens) =>
    selectMusic(
      1,
      { title: 'Hanuman Chalisa', artists: [], limit: 1 },
      undefined,
      async () => ({ ...profileData, listens }),
      async () => []
    );
  const profileData = await profile();
  assert.deepEqual(await chooseFor([history('hari', 1), history('other', 90)]), [requested]);
  assert.deepEqual(await chooseFor([history('hari', 1, 5), history('other', 90)]), [rows[0]]);
  assert.deepEqual(await chooseFor([]), []);
  const popular = { id: 'popular', name: 'Popular' };
  const preferred = {
    id: 'preferred',
    name: 'Preferred',
    language: 'hindi',
    artist_map: { primary_artists: [{ id: 'fav', name: 'Favourite' }] },
  };
  rows = [popular, preferred];
  const taste = async () => ({
    ...(await profile()),
    listens: [],
    taste: { artists: [{ id: 'fav' }], languages: ['hindi'] },
  });
  assert.deepEqual(
    await selectMusic(1, { artists: [], mood: 'chill', limit: 1 }, undefined, taste),
    [preferred]
  );
  await selectMusic(
    42,
    { artists: [], likedOnly: true, album: 'Bhakti Sagar', limit: 10 },
    undefined,
    taste
  );
  assert.equal(queries.at(-1).userId, 42);
  assert.equal(queries.at(-1).album, 'Bhakti Sagar');
});

it('shares one in-flight listener profile per request and never across requests', async () => {
  const { requestProfile } = await import('./select.service');
  const loads: number[] = [];
  const load = async (userId: number) => {
    loads.push(userId);
    return { userId };
  };
  const first = requestProfile(1, load);
  const next = requestProfile(1, load);
  const other = requestProfile(2, load);
  assert.deepEqual(loads, []);
  assert.equal(first(), first());
  await Promise.all([first(), next(), other()]);
  assert.deepEqual(loads, [1, 1, 2]);
});

it('scopes refinements to the signed-in playlist before ranking and never widens an empty result', async (t) => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://localhost/assistant_test';
  t.after(() => {
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  });
  const { default: db } = await import('@/utils/sequelize');
  const { musicSelector } = await import('./select.service');
  const query = t.mock.method(db, 'query', async (sql, { replacements }) => {
    assert.match(sql, /p.id = :sourcePlaylistId AND p."userId" = :userId/);
    assert.match(sql, /ps."songRefId" = s.id/);
    assert.match(sql, /s.language = :language/);
    assert.equal(replacements.sourcePlaylistId, 77);
    assert.equal(replacements.userId, 42);
    assert.equal(replacements.language, 'hindi');
    return [];
  });
  const select = musicSelector(42, undefined, [], async () => ({
    listens: [],
    dislikes: { artistIds: new Set(), songIds: new Set(), titles: new Set() },
  }));
  assert.deepEqual(
    await select({ artists: [], limit: 12, language: 'hindi', sourcePlaylistId: 77 }),
    []
  );
  assert.equal(query.mock.callCount(), 1);
});

it('orders real plays ahead of likes and excludes blocked and disliked songs', async (t) => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://localhost/assistant_test';
  t.after(() => {
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  });
  const { Song } = await import('@/models/index');
  const { musicSelector } = await import('./select.service');
  const tracks = ['liked', 'recent', 'favorite', 'blocked', 'disliked', 'unplayable'];
  const { default: db } = await import('@/utils/sequelize');
  t.mock.method(db, 'query', async () =>
    tracks.map((songId) => ({ songId, mood: 'party', lists: '1' }))
  );
  t.mock.method(Song, 'findAll', async () =>
    tracks.map((songId) => ({
      songId,
      songData: {
        id: songId,
        language: 'hindi',
        download_url: songId === 'unplayable' ? [] : [{ link: 'audio' }],
        artist_map: { primary_artists: [{ id: songId }] },
      },
    }))
  );
  const profile = async () => ({
    listens: tracks.map((songId, playedCount) => ({
      name: songId,
      songId,
      playedCount: playedCount * 2,
      totalPlayTime: playedCount * 120,
      skipCount: 0,
    })),
    dislikes: {
      songIds: new Set(['disliked']),
      titles: new Set(),
      artistIds: new Set(['blocked']),
    },
  });
  const select = musicSelector(1, undefined, [], profile);
  const songs = await select({ artists: [], limit: 3, mostPlayed: true });
  assert.deepEqual(
    songs.map((song) => song.id),
    ['favorite', 'recent']
  );
});

it('checks soundtrack boundaries, exact release preference, ties and alternate spellings after exclusions', async (t) => {
  const originalUrl = process.env.DATABASE_URL;
  t.after(() => {
    if (originalUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalUrl;
  });
  process.env.DATABASE_URL = 'postgres://localhost/assistant_test';
  const { default: db } = await import('@/utils/sequelize');
  const { selectMusic } = await import('./select.service');
  const profile = async () => ({
    listens: [],
    dislikes: { artistIds: new Set(), songIds: new Set(['blocked']), titles: new Set() },
  });
  const row = (id, albumName, name = 'Satellites') => ({ albumName, songData: { id, name } });
  const sequel = row('sequel', 'Atlas: Beyond');
  const original = row('original', 'Atlas');
  const rows = [
    row('unrelated', 'Atlasland'),
    row('blocked', 'Atlas'),
    row('wrong', 'Atlas', 'Horizons'),
    sequel,
  ];
  t.mock.method(db, 'transaction', async (read) => read({}));
  t.mock.method(db, 'query', async (sql) => (sql.startsWith('SET LOCAL') ? [] : rows));
  const select = (filters, match) => selectMusic(1, filters, match, profile);
  const play = async () => (await resolveMusic('play Satellites from Atlas', select))?.songs;
  assert.deepEqual(await play(), [sequel.songData]);
  assert.deepEqual((await resolveMusic('Play Satellites Atlas', select))?.songs, [sequel.songData]);
  const literal = row('literal', 'Other', 'Satellites Atlas');
  rows.push(literal);
  assert.deepEqual((await resolveMusic('Satellites Atlas', select))?.songs, [literal.songData]);
  rows.pop();
  rows.push(original);
  assert.deepEqual(await play(), [original.songData]);
  rows.pop();
  rows.push(row('alternate', 'Atlas 3'));
  await assert.rejects(play, AmbiguousTrack);
  await assert.rejects(resolveMusic('Satellites', select), AmbiguousTrack);
  rows.splice(0, rows.length, row('near', 'Other', 'Satellites'));
  assert.deepEqual(await play(), []);
  assert.deepEqual((await resolveMusic('Satelites', select))?.songs, []);
  rows.splice(0, rows.length, row('only', 'Other', 'Phase One'));
  const filters = { artists: [], title: 'Fase One', limit: 1 };
  assert.deepEqual(await selectMusic(1, filters, 'exactTitle', profile, undefined, ['Phase One']), [
    rows[0].songData,
  ]);
});
