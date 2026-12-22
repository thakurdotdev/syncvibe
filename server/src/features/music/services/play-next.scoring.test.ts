import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  worshipRecording,
  regionalFit,
  genreFit,
  neighborStyle,
  recordingStyles,
  regionalPrayer,
  instrumentalReserve,
  albumContinuity,
  matchesLanguage,
  cleanTitle,
  playbackMood,
  devotionalCredit,
  fillSparseRanking,
  hasPlausibleLength,
  hasVariantTag,
  isRelatedToSeed,
  isVersionOfSeed,
  rankWithDiversity,
  moodFit,
  scoreSong,
  type SongEntry,
} from './play-next.scoring';

const song = (overrides: Partial<SongEntry> = {}): SongEntry => ({
  id: 1,
  songId: 'a',
  name: 'Song',
  singers: [],
  musicDirectors: [],
  lyricists: [],
  albumName: '',
  albumId: '',
  language: 'hindi',
  duration: 240,
  playCount: 0,
  year: 0,
  isVariant: false,
  ...overrides,
});

describe('isVersionOfSeed', () => {
  it('catches copies, covers and remixes of the playing song', () => {
    assert.ok(isVersionOfSeed('Hanuman Chalisa', 'Hanuman Chalisa'));
    assert.ok(isVersionOfSeed('Raataan Lambiyan (Lofi Flip)', 'Raataan Lambiyan'));
    assert.ok(isVersionOfSeed('Munbe Vaa - Cover Version', 'Munbe Vaa'));
    assert.ok(isVersionOfSeed('New York X Munbe Vaa', 'Munbe Vaa'));
    assert.ok(isVersionOfSeed('Kala Chashma Club Mix DJ Notorious', 'Kala Chashma'));
    assert.ok(isVersionOfSeed('Kala Chashma', 'Kala Chashma Club Mix DJ Notorious'));
    assert.ok(isVersionOfSeed('Saiyaara Reprise - Female', 'Saiyaara'));
  });

  it('leaves different songs alone', () => {
    assert.ok(!isVersionOfSeed('Tum Hi Aana', 'Tum Hi Ho'));
    assert.ok(!isVersionOfSeed('Baarish Ban Jaana', 'Baarish'));
    assert.ok(!isVersionOfSeed('Aashiqui 2 Mashup', 'Tum Hi Ho'));
  });
});

describe('hasVariantTag', () => {
  it('recognises variant titles', () => {
    assert.ok(hasVariantTag('9XM Smashup # 55'));
    assert.ok(hasVariantTag('Saturday Saturday (Sped Up)'));
    assert.ok(hasVariantTag('Sanam Re (Lounge Mix)'));
    assert.ok(hasVariantTag('Mere Dil Mein (Dialogue Version)'));
  });

  it('does not match words that only contain a tag', () => {
    assert.ok(!hasVariantTag('Mixed Feelings'));
    assert.ok(!hasVariantTag('Trapped'));
  });
});

describe('hasPlausibleLength', () => {
  it('keeps long tracks away from normal songs', () => {
    assert.ok(!hasPlausibleLength(song({ duration: 1716 }), song({ duration: 230 })));
    assert.ok(!hasPlausibleLength(song({ duration: 30 }), song({ duration: 230 })));
  });

  it('lets long tracks follow long tracks, and keeps songs of unknown length', () => {
    assert.ok(hasPlausibleLength(song({ duration: 3201 }), song({ duration: 723 })));
    assert.ok(hasPlausibleLength(song({ duration: 0 }), song({ duration: 230 })));
  });
});

describe('scoreSong', () => {
  const seed = song({ singers: ['arijit singh'], musicDirectors: ['pritam'] });

  it('ignores how long a song is', () => {
    const short = scoreSong(song({ singers: ['arijit singh'], duration: 200 }), seed);
    const long = scoreSong(song({ singers: ['arijit singh'], duration: 280 }), seed);
    assert.equal(short, long);
  });

  it('keeps a shared singer from pulling in another language', () => {
    const otherLanguage = scoreSong(song({ singers: ['arijit singh'], language: 'tamil' }), seed);
    const sameLanguage = scoreSong(song({ singers: ['arijit singh'] }), seed);
    assert.ok(otherLanguage < 25, 'below the minimum score');
    assert.ok(sameLanguage > otherLanguage);
  });
});

describe('scoreSong with playlist links', () => {
  const seed = song({ singers: ['arijit singh'] });

  it('adds points for a link, up to a cap', () => {
    const none = scoreSong(song(), seed);
    assert.equal(scoreSong(song(), seed, 0.25) - none, 30);
    assert.equal(scoreSong(song(), seed, 5) - none, 70);
  });

  it('lets a strong link beat a shared singer alone', () => {
    const strongLink = scoreSong(song(), seed, 0.5);
    const sharedSinger = scoreSong(song({ singers: ['arijit singh'] }), seed);
    assert.ok(strongLink > sharedSinger);
  });
});

describe('isRelatedToSeed', () => {
  const seed = song({
    singers: ['arijit singh'],
    musicDirectors: ['pritam'],
    albumId: 'al1',
    year: 2016,
  });

  it('turns away a song that only shares the language and era', () => {
    assert.equal(isRelatedToSeed(song({ singers: ['badshah'], year: 2016 }), seed), false);
  });

  it('accepts a shared singer, composer, album or an editorial link', () => {
    assert.ok(isRelatedToSeed(song({ singers: ['arijit singh'] }), seed));
    assert.ok(isRelatedToSeed(song({ musicDirectors: ['pritam'] }), seed));
    assert.ok(isRelatedToSeed(song({ albumId: 'al1' }), seed));
    assert.ok(isRelatedToSeed(song(), seed, 0.1));
  });

  it('does not count a shared lyricist alone', () => {
    assert.equal(
      isRelatedToSeed(song({ lyricists: ['manoj muntashir'] }), {
        ...seed,
        lyricists: ['manoj muntashir'],
      }),
      false
    );
  });
});

it('uses compatible moods gently and leaves unknown labels neutral', () => {
  assert.ok(moodFit('sad', 'sad') > moodFit('sad', 'chill'));
  assert.ok(moodFit('party', 'workout') > 0);
  assert.ok(moodFit('workout', 'sad') < 0);
  assert.equal(moodFit('sad', undefined), 0);
  assert.equal(moodFit('retro', 'chill'), 0);
});

describe('rankWithDiversity', () => {
  const item = (songId: string, score: number, topSinger: string, name = songId) => ({
    songId,
    score,
    name,
    topSinger,
  });

  it('fills gaps after regular matches even when diversity would promote a fallback', () => {
    const regular = [item('a1', 35, 'a'), item('a2', 26, 'a')];
    const reserve = [item('copy', 20, 'b', 'a1'), item('b1', 19, 'b')];
    assert.deepEqual(fillSparseRanking(regular, reserve, 3), ['a1', 'a2', 'b1']);
  });

  it('keeps strong matches above weak ones from other singers', () => {
    const ranked = rankWithDiversity(
      [
        item('a1', 100, 'a'),
        item('a2', 90, 'a'),
        item('b1', 80, 'b'),
        item('c1', 30, 'c'),
        item('d1', 20, 'd'),
      ],
      5
    );
    assert.deepEqual(ranked, ['a1', 'b1', 'a2', 'c1', 'd1']);
  });

  it('caps songs per singer and drops repeated titles', () => {
    const ranked = rankWithDiversity(
      [
        item('1', 9, 'a'),
        item('2', 8, 'a'),
        item('3', 7, 'a'),
        item('4', 6, 'a'),
        item('5', 5, 'a'),
        item('6', 4, 'b', '1'),
      ],
      10
    );
    assert.deepEqual(ranked, ['1', '2', '3', '4']);
  });

  it('does not pull a weak alternative ahead just to rotate artists', () => {
    assert.deepEqual(
      rankWithDiversity([item('a', 100, 'x'), item('b', 95, 'x'), item('c', 30, 'y')], 2),
      ['a', 'b']
    );
  });

  it('respects the limit', () => {
    assert.equal(rankWithDiversity([item('a', 2, 'a'), item('b', 1, 'b')], 1).length, 1);
  });
});

describe('soundtrack diversity for audio pilot seeds', () => {
  it('defers the third song from an album, keeping it when choices run out', () => {
    const items = ['a', 'a', 'a', 'b', 'c', 'd', 'e'].map((album, i) => ({
      songId: String(i),
      name: String(i),
      score: 100 - i,
      topSinger: String(i),
      album,
    }));
    assert.deepEqual(rankWithDiversity(items, 7), ['0', '1', '3', '4', '5', '6', '2']);
    assert.deepEqual(rankWithDiversity(items.slice(0, 3), 3), ['0', '1', '2']);
  });
});

it('collapses alternate punctuation on title-track releases', () => {
  assert.ok(
    isVersionOfSeed('Pal Pal Dil Ke Paas- Title Track', 'Pal Pal Dil Ke Paas – Title Track')
  );
  assert.ok(isVersionOfSeed('Don’t Stop', 'Dont Stop'));
});
it('recognizes worship catalog credits without treating a shared singer as worship', () => {
  assert.ok(worshipRecording(song({ albumName: 'Yesayya Divyatejam' })));
  assert.ok(worshipRecording(song({ singers: ['Ramesh Hosanna Ministries'] })));
  assert.ok(!worshipRecording(song({ name: 'Hosanna', singers: ['Anuradha Paudwal'] })));
});

it('separates era from energy and recognizes explicit religious credits and duet versions', () => {
  assert.equal(playbackMood('Track', 'retro', 'soft'), 'soft');
  assert.ok(moodFit('romantic', playbackMood('Dard E Disco', 'retro')) < 0);
  assert.equal(playbackMood('Track', 'sad', 'party'), 'sad');
  assert.ok(devotionalCredit('Singer, Pujya Example Ji Maharaj'));
  assert.ok(!devotionalCredit('Example Ji'));
  assert.ok(isVersionOfSeed('Perfect Duet (with Beyoncé)', 'Perfect'));
});

it('recognizes alternate releases in both directions while preserving distinct one-word titles', () => {
  for (const alternate of [
    'Aashiyan Solo',
    'Aashiyan - Female Version',
    'Aashiyan Original Soundtrack',
    'Aashiyan (Film Version)',
  ]) {
    assert.equal(cleanTitle(alternate), 'aashiyan');
    assert.ok(isVersionOfSeed('Aashiyan', alternate));
    assert.ok(isVersionOfSeed(alternate, 'Aashiyan'));
  }
  assert.equal(cleanTitle('Solo'), 'solo');
  assert.equal(cleanTitle('Solo Dancer'), 'solo dancer');
});
it('requires a known language, respects regional styles and rejects mixed devotional context', () => {
  const a = song({ language: 'maithili', name: 'Ram Vivah Geet', duration: 215, year: 2020 });
  assert.ok(matchesLanguage(' MAITHILI ', a.language));
  assert.ok(!matchesLanguage('unknown', 'unknown'));
  assert.ok(!matchesLanguage('maithili', null));
  assert.equal(regionalFit(a, { ...a, language: 'hindi' }), 0);
  assert.equal(regionalFit(a, { ...a, name: 'Dance Number' }), 0);
  assert.equal(regionalFit(a, a, 'party', 'sad'), 0);
  assert.ok(regionalFit(a, { ...a, name: 'Sakhi Hey Ram Vivah' }) > 0);
  assert.equal(regionalFit(song({ year: 2020 }), song({ year: 2020, name: 'Mataji Mahima' })), 0);
});
it('does not let a soundtrack override missing evidence or a large energy gap', () => {
  assert.ok(!albumContinuity(0));
  assert.ok(albumContinuity(0, undefined, undefined, undefined, true));
  assert.ok(!albumContinuity(-42, 0.99, undefined, undefined, true));
  assert.ok(albumContinuity(8));
  assert.ok(albumContinuity(0, 0.92));
  assert.ok(!albumContinuity(32, 0.96, [0, 0, 0, 0, -1], [0, 0, 0, 0, 1]));
});

it('uses explicit subgenres without guessing a style from an unknown recording', () => {
  const rock = recordingStyles('Alternative Rock');
  assert.ok(genreFit(rock, recordingStyles('Hits', new Set(['pop']))) < 0);
  assert.ok(genreFit(rock, recordingStyles('Indie Rock')) > 0);
  assert.equal(genreFit(rock, recordingStyles('Rocket Man')), 0);
  assert.ok(genreFit(recordingStyles('Rajasthani Folk'), recordingStyles('Byah Ke Geet')) < 0);
});
it('separates regional worship from wedding songs even with the same mood and era', () => {
  const seed = song({ name: 'Mara Sanvariya Ji Seth', language: 'rajasthani', year: 2021 });
  assert.ok(regionalPrayer(seed.name));
  assert.ok(regionalPrayer('खाटू श्याम'));
  assert.ok(!regionalPrayer('Sawariya'));
  assert.equal(
    regionalFit(seed, { ...seed, name: 'DJ Chale Byah Ki Bahar' }, 'party', 'party', 0.95),
    0
  );
});
it('requires supporting evidence for isolated instrumentals', () => {
  const seed = song({ language: 'instrumental', name: 'Fusion (Live)' });
  const other = { ...seed, name: 'Raag' };
  assert.ok(instrumentalReserve(seed, other, 7, false) > 0);
  assert.ok(instrumentalReserve(seed, other, 2, true) > 0);
  assert.equal(instrumentalReserve(seed, other, 0, false), 0);
  for (const change of [
    { language: 'english' },
    { duration: 60 },
    { name: 'Sleep Meditation' },
    { isVariant: true },
  ])
    assert.equal(instrumentalReserve(seed, { ...other, ...change }, 10, true), 0);
});
it('borrows subgenre only from a consensus of close labelled recordings', () => {
  const labels = new Map(
    ['a', 'b', 'c', 'd'].map((id) => [id, new Set([id === 'd' ? 'pop' : 'rock'])])
  );
  const neighbors = new Map([
    ['a', 0.9],
    ['b', 0.92],
    ['c', 0.87],
    ['d', 0.91],
  ]);
  assert.equal(neighborStyle(neighbors, labels).size, 0);
  neighbors.set('c', 0.94);
  assert.deepEqual([...neighborStyle(neighbors, labels)], ['rock']);
});
