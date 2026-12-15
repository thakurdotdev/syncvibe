import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchLyric, rankSearch, words } from './search.logic';

const song = (id: string, name: string, artist = 'Arijit Singh') => ({
  id,
  name,
  album: { name: 'Aashiqui 2' },
  artist_map: { primary_artists: [{ name: artist }] },
});

test('Hindi and Roman titles, spacing and punctuation resolve together', () => {
  assert.equal(words('  तुम ही हो! '), 'tum hi ho');
  assert.equal(words('ＴＵＭ–Hi Ho'), 'tum hi ho');
  assert.equal(words('காதல்'), 'காதல்');
});
test('typos, split artist/title and prefixes keep relevant matches', () => {
  const track = { song: song('1', 'Tum Hi Ho') };
  for (const query of ['arjit sing', 'arijit tum', 'tum he hoo', 'तुम ही हो', 'aashiqui 2']) {
    assert.equal(rankSearch(query, [track]).ranked[0]?.song.id, '1', query);
  }
  assert.deepEqual(rankSearch('arij', [track]).suggestions, ['Arijit Singh']);
});
test('a lyric can cross lines and starts at the first word, including at zero', () => {
  const lines = [
    { t: 0, text: 'We follow the light' },
    { t: 4500, text: 'across the sea' },
  ];
  assert.deepEqual(matchLyric('the light across', lines, null), {
    before: 'We follow ',
    text: 'the light · across',
    after: ' the sea',
    positionMs: 0,
  });
  assert.equal(matchLyric('acros the sea', lines, null)?.positionMs, 4500);
  assert.equal(matchLyric('light follow', lines, null), undefined);
  assert.deepEqual(matchLyric('the sea', null, 'Across the sea'), {
    before: 'Across ',
    text: 'the sea',
  });
});
test('exact line beats an earlier typo and the last word can still be incomplete', () => {
  assert.equal(
    matchLyric(
      'blue oce',
      [
        { t: 150, text: 'Blus ocean' },
        { t: 2200, text: 'Blue ocean' },
      ],
      null
    )?.positionMs,
    2200
  );
});
test('each song appears once, retaining lyric evidence and preferring an exact title', () => {
  const hit = song('1', 'Another title');
  const match = { text: 'Morning light' };
  const { ranked } = rankSearch('morning light', [
    { song: hit },
    { song: hit, match },
    { song: hit, externalRank: 0 },
    { song: song('2', 'Morning light') },
  ]);
  assert.deepEqual(
    ranked.map((r) => r.song.id),
    ['2', '1']
  );
  assert.deepEqual(ranked[1]?.match, match);
});
test('favourite artists break ties without displacing an exact title', () => {
  const candidates = [
    { song: song('a', 'Blue sky', 'A') },
    { song: song('b', 'Blue moon', 'B') },
    { song: song('c', 'Blue', 'C') },
  ];
  const result = rankSearch('blue', candidates, {
    artists: [{ id: 'b', name: 'B' }],
    languages: [],
    shareListening: false,
  });
  assert.deepEqual(
    result.ranked.map((r) => r.song.id),
    ['c', 'b', 'a']
  );
  assert.deepEqual(result.suggestions, ['Blue moon', 'Blue sky']);
});

test('a title can be paired with a misspelled artist from catalog credits', () => {
  const track = { song: { id: '1', name: 'Tum Hi Ho' }, artistNames: 'Mithoon, Arijit Singh' };
  assert.equal(rankSearch('tum arjit', [track]).ranked[0]?.song.id, '1');
});

test('later catalog windows do not reorder earlier pages or duplicate external hits', () => {
  const first = { song: song('b', 'Arijit live'), window: 0 };
  const later = { song: song('a', 'Arijit live'), window: 1 };
  const external = { song: song('z', 'Arijit'), externalRank: 0 };
  const ids = (candidates: Parameters<typeof rankSearch>[1]) =>
    rankSearch('arijit', candidates).ranked.map((r) => r.song.id);
  assert.deepEqual(ids([first, external]), ['z', 'b']);
  assert.deepEqual(ids([first, later, { song: external.song, window: 1 }, external]), [
    'z',
    'b',
    'a',
  ]);
});
