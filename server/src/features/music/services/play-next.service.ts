import {
  acousticCopy,
  hasAcousticCopy,
  composition,
  clusterFit,
  consensus,
  inferLanguage,
  localTaste,
} from './play-next.context';
import {
  audioMood,
  traitFit,
  styleMatch,
  sparseAudio,
  reserveSimilarity,
  audioForSeed,
  loadIndex,
  audioMatch,
  audioBaseline,
} from './play-next.audio';
import { relatedThemes } from './themes.service';
import { Op, QueryTypes } from 'sequelize';
import { Song } from '@/models/index';
import { cache } from '@/utils/redis';
import sequelize from '@/utils/sequelize';
import {
  cleanTitle,
  matchesLanguage,
  sameAlbum,
  regionalFit,
  recordingStyles,
  genreFit,
  neighborStyle,
  regionalPrayer,
  instrumentalReserve,
  albumContinuity,
  devotionalCredit,
  playbackMood,
  fillSparseRanking,
  worshipRecording,
  moodFit,
  hasPlausibleLength,
  hasVariantTag,
  isRelatedToSeed,
  isVersionOfSeed,
  normalize,
  rankWithDiversity,
  scoreSong,
  type ScoredItem,
  type SongEntry,
} from './play-next.scoring';
import {
  personalizePlayNext,
  contextTaste,
  priorQueues,
  exposurePenalty,
  type QueueExposure,
  steerPlayNext,
  spaceTracks,
  recentlyPlayed,
  type Steer,
} from './play-next.personal';
import { loadProfile, loadSongFacts, type ListenerProfile } from './listener.service';
import { withoutBlockedArtists } from './artist-block.logic';
import { devotionalMatch, devotionalPlaylist, devotionalTitle } from './moods';
import { moodStation, songMoods, stationPool } from './mood.service';
import { artistWeights, fuseRelated, pickSeeds } from './recommendation.scoring';

const CACHE_TTL = 30 * 24 * 60 * 60;
/** Playlists change, so combined results are recomputed sooner. */
const HYBRID_CACHE_TTL = 7 * 24 * 60 * 60;
const MAX_LINKED_SONGS = 150;
const SINGLE_ARTIST_PLAYLIST_WEIGHT = 0.25;
/**
 * Popularity charts ("Top 50", "Trending", "Most Searched") hold whatever is big this week, so
 * being on one says little about fit. One that also names a mood or genre is a real list.
 */
const CHART_PLAYLIST_WEIGHT = 0.25;
const CHART_NAME =
  '(top ?[0-9]+|trending|superhits|hit songs|most searched|viral|new releases?|chartbusters?|top songs)';
const MOOD_OR_GENRE_NAME =
  '(love|romantic|dance|party|sad|hip ?hop|rap|devotional|bhakti|lo-?fi|workout|chill|rock|retro|[0-9]{4}s|decade)';
const LINK_SHRINKAGE = 2;

/** Read on each call so that switching the flag and restarting takes effect cleanly. */
const isHybridEngine = (): boolean =>
  !process.env.RECO_ENGINE || process.env.RECO_ENGINE === 'hybrid';
const indexPath = process.env.PLAY_NEXT_AUDIO_INDEX;
const audioIndex = loadIndex(indexPath);
async function rankingFor(id: string) {
  const hybrid = isHybridEngine();
  const audio = hybrid ? await audioForSeed(indexPath, id, audioIndex) : undefined;
  const key = audio
    ? `pn:h12:audio2:${audio.revision}:${id}`
    : `${hybrid ? 'pn:h12:' : 'pn:v17:'}${id}`;
  return { key, traits: audio?.traits, neighbors: audio?.neighbors };
}
const cacheTtl = (): number => (isHybridEngine() ? HYBRID_CACHE_TTL : CACHE_TTL);
const SONG_ATTRS = [
  'id',
  'songId',
  'name',
  'artistNames',
  'albumName',
  'language',
  'duration',
  'songData',
] as const;
const devotionalRecording = new RegExp(devotionalTitle, 'iu');
const MIN_SCORE_THRESHOLD = 25;
/** A room's taste is read from at most this many people, so a full room stays quick. */
const MAX_ROOM_LISTENERS = 8;
/** How many places a song by an artist everyone in the room loves moves up. */
const ROOM_FIT_POINTS = 8;

interface SongRow {
  id: number;
  songId: string;
  name: string;
  artistNames: string;
  albumName: string;
  language: string;
  duration: number;
  songData: Record<string, unknown>;
  year?: string;
}

const buildArtistILike = (name: string) => {
  if (name.length <= 3) {
    return {
      [Op.or]: [
        { artistNames: { [Op.iLike]: `${name}` } },
        { artistNames: { [Op.iLike]: `${name}, %` } },
        { artistNames: { [Op.iLike]: `%, ${name}` } },
        { artistNames: { [Op.iLike]: `%, ${name}, %` } },
      ],
    };
  }
  return { artistNames: { [Op.iLike]: `%${name}%` } };
};

/**
 * Saavn credits lyricists as "Singer, Lyricist" and lists actors in `artistNames`, so both are
 * left out: a shared lyricist or actor says little about how two songs sound.
 */
const NOT_SINGING = ['lyricist', 'starring', 'actor', 'composer', 'music director'];

const extractSingers = (songData: Record<string, unknown>, artistNamesStr = ''): string[] => {
  const artistMap = songData?.artist_map as Record<string, unknown> | undefined;
  const credits = (artistMap?.artists as Array<{ name?: string; role?: string }>) || [];
  const notSinging = new Set(
    credits
      .filter((a) => NOT_SINGING.some((role) => (a?.role || '').toLowerCase().includes(role)))
      .map((a) => normalize(a?.name))
  );

  const primaryArtists = ((artistMap?.primary_artists as Array<{ name?: string }>) || [])
    .map((a) => normalize(a?.name))
    .filter(Boolean);

  const artists = credits
    .filter((a) => {
      const role = (a?.role || '').toLowerCase();
      return role.includes('singer') || role.includes('primary') || !role;
    })
    .map((a) => normalize(a?.name))
    .filter(Boolean);

  let subtitleSinger = '';
  const subtitle = songData?.subtitle as string | undefined;
  if (subtitle?.includes(' - ')) {
    subtitleSinger = normalize(subtitle.split(' - ')[0]);
  }

  const fromStr = (artistNamesStr || '')
    .split(',')
    .map((s) => normalize(s))
    .filter(Boolean);

  // Unstructured credits often include the entire film cast.
  const structured = [...artists, ...primaryArtists];
  return [
    ...new Set(
      structured.length
        ? structured
        : fromStr.length
          ? fromStr
          : subtitleSinger.split(',').map(normalize)
    ),
  ].filter((s) => s && s !== 'unknown' && !notSinging.has(s));
};

const extractMusicDirectors = (songData: Record<string, unknown>): string[] => {
  const artistMap = songData?.artist_map as Record<string, unknown> | undefined;
  const artists = (artistMap?.artists as Array<{ name?: string; role?: string }>) || [];
  const fromRole = artists
    .filter((a) => {
      const role = (a?.role || '').toLowerCase();
      return role.includes('music') || role.includes('composer');
    })
    .map((a) => normalize(a?.name));

  const fromField = ((songData?.music as string) || '')
    .split(',')
    .map((c) => normalize(c))
    .filter((c) => c && c !== 'unknown');

  return [...new Set([...fromRole, ...fromField])].filter(Boolean);
};

const extractLyricists = (songData: Record<string, unknown>): string[] => {
  const artistMap = songData?.artist_map as Record<string, unknown> | undefined;
  const artists = (artistMap?.artists as Array<{ name?: string; role?: string }>) || [];
  return artists
    .filter((a) => (a?.role || '').toLowerCase().includes('lyricist'))
    .map((a) => normalize(a?.name))
    .filter(Boolean);
};

const buildEntry = (song: SongRow): SongEntry => {
  const sd = song.songData || {};
  const rawYear = parseInt((sd.year as string) || song.year || '0', 10);
  return {
    id: song.id,
    songId: song.songId,
    name: song.name || (sd.name as string) || 'Unknown',
    singers: extractSingers(sd, song.artistNames),
    musicDirectors: extractMusicDirectors(sd),
    lyricists: extractLyricists(sd),
    albumName: normalize(song.albumName || (sd.album as string) || ''),
    albumId: (sd.album_id as string) || '',
    language: normalize(song.language || (sd.language as string) || ''),
    duration: song.duration || (sd.duration as number) || 0,
    playCount: parseInt(sd.play_count as string, 10) || 0,
    year: isNaN(rawYear) ? 0 : rawYear,
    isVariant: hasVariantTag(song.name || (sd.name as string) || ''),
  };
};

/** Songs that editors place with the seed, strongest first, in the seed's language. */
const getLinkedCandidates = async (
  baseSongId: string,
  language: string
): Promise<Array<{ song: SongRow; linkStrength: number }>> => {
  if (!language) return [];
  try {
    const weight = `CASE WHEN p."isSingleArtist" THEN ${SINGLE_ARTIST_PLAYLIST_WEIGHT}
      WHEN p.name ~* :chartName AND p.name !~* :moodName THEN ${CHART_PLAYLIST_WEIGHT}
      ELSE 1 END`;
    const rows = (await sequelize.query(
      `
      WITH seed AS (
        SELECT ps."playlistId", ${weight} AS weight
        FROM editorial_playlist_songs ps
        JOIN editorial_playlists p ON p.id = ps."playlistId"
        WHERE ps."songId" = :baseSongId
      ),
      together AS (
        SELECT ps."songId", SUM(seed.weight) AS shared
        FROM seed
        JOIN editorial_playlist_songs ps ON ps."playlistId" = seed."playlistId"
        WHERE ps."songId" <> :baseSongId
        GROUP BY ps."songId"
      ),
      appearances AS (
        SELECT ps."songId", SUM(${weight}) AS total
        FROM editorial_playlist_songs ps
        JOIN editorial_playlists p ON p.id = ps."playlistId"
        WHERE ps."songId" IN (SELECT "songId" FROM together)
        GROUP BY ps."songId"
      )
      SELECT s.id, s."songId", s.name, s."artistNames", s."albumName", s.language, s.duration,
        s."songData",
        t.shared / (SQRT((SELECT SUM(weight) FROM seed) * a.total) + :shrinkage) AS strength
      FROM together t
      JOIN appearances a ON a."songId" = t."songId"
      JOIN songs s ON s."songId" = t."songId"
      WHERE s.language = :language
      ORDER BY strength DESC
      LIMIT :limit
      `,
      {
        replacements: {
          baseSongId,
          language,
          shrinkage: LINK_SHRINKAGE,
          chartName: CHART_NAME,
          moodName: MOOD_OR_GENRE_NAME,
          limit: MAX_LINKED_SONGS,
        },
        type: QueryTypes.SELECT,
      }
    )) as Array<SongRow & { strength: string }>;
    return rows.map(({ strength, ...song }) => ({ song, linkStrength: Number(strength) }));
  } catch (err) {
    // The tables may not exist yet: carry on with the other candidates.
    console.error('[PlayNext] Playlist link search error:', (err as Error).message);
    return [];
  }
};

/**
 * Same language first and then the best known, so a big singer's 250 slots aren't an arbitrary
 * pick that can crowd out the seed's own language.
 */
const candidateOrder = (language: string) =>
  sequelize.literal(
    `("language" = ${sequelize.escape(language)}) DESC NULLS LAST, ` +
      `CASE WHEN "songData"->>'play_count' ~ '^[0-9]+$' ` +
      `THEN ("songData"->>'play_count')::bigint ELSE 0 END DESC`
  );

// Read only when catalog metadata is missing. Count distinct recordings, not playlist appearances.
async function resolveLanguage(id: string, language: string) {
  if (normalize(language) && normalize(language) !== 'unknown') return normalize(language);
  const key = 'pn:language:1:' + id;
  const cached = await cache.get<string>(key);
  if (cached) return cached;
  const rows = await sequelize
    .query<{ source: string; language: string }>(
      `
      WITH seed AS (
        SELECT "albumName", lower(trim(split_part("artistNames", ',', 1))) AS artist
        FROM songs WHERE "songId" = $id
      ), evidence AS (
        SELECT 'album' AS source, s."songId", s.language
        FROM songs s JOIN seed b ON s."albumName" = b."albumName"
        WHERE b."albumName" <> ''
        UNION ALL
        SELECT 'artist', s."songId", s.language
        FROM songs s JOIN seed b ON lower(trim(split_part(s."artistNames", ',', 1))) = b.artist
        WHERE b.artist NOT IN ('', 'unknown')
        UNION ALL
        SELECT DISTINCT 'editor', s."songId", s.language
        FROM editorial_playlist_songs a
        JOIN editorial_playlists p ON p.id = a."playlistId" AND NOT p."isSingleArtist"
        JOIN editorial_playlist_songs b ON b."playlistId" = p.id
        JOIN songs s ON s."songId" = b."songId"
        WHERE a."songId" = $id
      )
      SELECT source, language FROM evidence WHERE "songId" <> $id AND language IS NOT NULL`,
      { type: QueryTypes.SELECT, bind: { id } }
    )
    .catch(() => null);
  if (!rows) return 'unknown';
  const groups: Record<string, string[]> = {};
  for (const row of rows) (groups[row.source] ??= []).push(row.language);
  const result = inferLanguage(groups) ?? 'unknown';
  await cache.set(key, result, result === 'unknown' ? 600 : 3600);
  return result;
}

const computeForSong = async (
  baseSongId: string,
  indexed?: Map<string, number>,
  seedTraits?: number[]
): Promise<string[]> => {
  const [baseSongRow] = await sequelize.query<SongRow & { devotional: boolean }>(
    `SELECT s.*, ${devotionalMatch} AS devotional FROM songs s WHERE s."songId" = :baseSongId`,
    {
      replacements: { baseSongId, devotionalTitle, pattern: devotionalPlaylist },
      type: QueryTypes.SELECT,
    }
  );
  if (!baseSongRow) return [];

  const baseSong = buildEntry(baseSongRow);
  baseSong.language = await resolveLanguage(baseSongId, baseSong.language);
  if (baseSong.language === 'unknown') return [];
  // A devotional singer's film credits are not evidence of devotional music. Keep
  // even a short queue on topic, including when the next song becomes the seed.
  const seedText = baseSong.name + ' ' + baseSong.albumName;
  const regionalDevotion = regionalPrayer(seedText);
  // A playlist can mix film recordings and worship. Strong recording metadata wins.
  const explicitPrayer =
    regionalDevotion ||
    devotionalCredit(baseSongRow.artistNames) ||
    devotionalRecording.test(seedText);
  let alternateMood: string | undefined;
  if (baseSongRow.devotional && !explicitPrayer) {
    const credits = baseSongRow.songData?.artist_map as
      | { artists?: { role?: string }[] }
      | undefined;
    const film = credits?.artists?.some((c) => /actor|starring/i.test(c?.role ?? ''));
    const close = [...(indexed ?? [])]
      .filter(([, v]) => v >= 0.88)
      .slice(0, 16)
      .map(([id]) => id);
    const labels = await songMoods([baseSongId, ...close], true);
    const group = consensus(close.flatMap((id) => (labels.has(id) ? [labels.get(id)!] : [])));
    const editorial = labels.get(baseSongId);
    if (group !== 'devotional' && (film || group === editorial))
      alternateMood = editorial && editorial !== 'devotional' ? editorial : group;
  }
  if (explicitPrayer || (baseSongRow.devotional && !alternateMood)) {
    const pool = await stationPool('devotional', [baseSong.language], regionalDevotion);
    const candidates = pool
      .filter(
        (row) =>
          row.songId !== baseSongId &&
          !isVersionOfSeed(row.name, baseSong.name) &&
          (!regionalDevotion ||
            regionalPrayer(row.name + ' ' + row.albumName) ||
            devotionalRecording.test(row.name + ' ' + row.albumName) ||
            devotionalCredit(row.artistNames)) &&
          hasPlausibleLength(row, baseSong)
      )
      .map((row, index) => ({
        songId: row.songId,
        name: row.name,
        topSinger: normalize(row.singer),
        score:
          (baseSong.singers.includes(normalize(row.singer)) ? pool.length : 0) +
          (regionalDevotion && regionalPrayer(row.name + ' ' + row.albumName) ? pool.length : 0) -
          index,
      }));
    return rankWithDiversity(candidates, 100);
  }
  // Only the seed decides what follows it. Co-listening was dropped: with a handful of
  // listeners it mostly reflected one person's mixed taste, so party songs followed sad ones.
  const candidateMap = new Map<string, { songRow: SongRow; linkStrength?: number }>();

  const links = isHybridEngine()
    ? getLinkedCandidates(baseSongId, baseSong.language)
    : Promise.resolve([]);

  const singerConditions = baseSong.singers
    .filter((s) => s && s !== 'unknown')
    .slice(0, 5)
    .map(buildArtistILike);
  const albumCondition = baseSongRow.albumName ? [{ albumName: baseSongRow.albumName }] : [];
  const primaryConditions = [...singerConditions, ...albumCondition];

  if (primaryConditions.length > 0) {
    const primaryCandidates = (await Song.findAll({
      where: {
        language: baseSong.language,
        [Op.or]: primaryConditions,
        songId: { [Op.ne]: baseSongId },
      },
      attributes: [...SONG_ATTRS],
      order: candidateOrder(baseSong.language),
      raw: true,
      limit: 250,
    })) as unknown as SongRow[];
    for (const c of primaryCandidates) {
      if (!candidateMap.has(c.songId)) candidateMap.set(c.songId, { songRow: c });
    }
  }

  for (const { song, linkStrength } of await links)
    candidateMap.set(song.songId, { songRow: song, linkStrength });
  if (candidateMap.size < 100) {
    const mdConditions = baseSong.musicDirectors
      .filter((m) => m && m !== 'unknown')
      .slice(0, 3)
      .map(buildArtistILike);
    if (mdConditions.length > 0 && baseSong.language) {
      const supplementary = (await Song.findAll({
        where: {
          [Op.and]: [
            { [Op.or]: mdConditions },
            { language: baseSong.language },
            { songId: { [Op.ne]: baseSongId } },
          ],
        },
        attributes: [...SONG_ATTRS],
        order: candidateOrder(baseSong.language),
        raw: true,
        limit: 150,
      })) as unknown as SongRow[];
      for (const c of supplementary) {
        if (!candidateMap.has(c.songId)) candidateMap.set(c.songId, { songRow: c });
      }
    }
  }

  const neighbors = baseSong.language && baseSong.language !== 'unknown' ? indexed : undefined;
  const baseline = audioBaseline(neighbors);
  const missing = [...(neighbors?.keys() ?? [])].filter((id) => !candidateMap.has(id));
  if (missing.length) {
    const extra = await Song.findAll({
      where: { songId: { [Op.in]: missing }, language: baseSong.language },
      attributes: [...SONG_ATTRS],
      raw: true,
    }).catch(() => []);
    for (const song of extra)
      candidateMap.set(song.songId, { songRow: song as unknown as SongRow });
  }

  // An isolated instrumental can have a published trait vector but no cosine neighbors.
  const instrumentals = new Set<string>();
  if (
    baseSong.language === 'instrumental' &&
    seedTraits &&
    baseSong.duration &&
    (neighbors?.size ?? 0) < 10
  ) {
    const rows = await Song.findAll({
      where: {
        language: 'instrumental',
        songId: { [Op.ne]: baseSongId },
        duration: {
          [Op.between]: [Math.ceil(baseSong.duration * 0.5), Math.floor(baseSong.duration * 1.5)],
        },
      },
      attributes: ['songId', 'name', 'artistNames', 'albumName', 'language', 'duration'],
      order: [
        [sequelize.literal('ABS("duration" - ' + sequelize.escape(baseSong.duration) + ')'), 'ASC'],
        ['id', 'ASC'],
      ],
      limit: 80,
      raw: true,
    }).catch(() => []);
    for (const row of rows) {
      if (row.songId === baseSongId || neighbors?.has(row.songId)) continue;
      instrumentals.add(row.songId);
      if (!candidateMap.has(row.songId))
        candidateMap.set(row.songId, { songRow: row as unknown as SongRow });
    }
  }

  // Only expand a genuinely small language catalog. Fetch compact metadata, not audio URLs.
  const regional = new Set<string>();
  if (
    candidateMap.size < 25 &&
    baseSong.language !== 'instrumental' &&
    !worshipRecording(baseSong)
  ) {
    const pool = await Song.findAll({
      where: { language: baseSong.language, songId: { [Op.ne]: baseSongId } },
      attributes: [
        'songId',
        'name',
        'artistNames',
        'albumName',
        'language',
        'duration',
        [sequelize.literal(`"songData"->>'year'`), 'year'],
      ],
      raw: true,
      limit: 501,
    }).catch(() => []);
    if (pool.length <= 500)
      for (const row of pool) {
        if (row.songId === baseSongId || candidateMap.has(row.songId)) continue;
        regional.add(row.songId);
        candidateMap.set(row.songId, { songRow: row as unknown as SongRow });
      }
  }

  // The same pool feeds Play Next, Daily Mix and Made for You. Lyrics can break a tie
  // only after the existing recording, language and minimum relevance checks.
  const ids = [...candidateMap.keys()];
  // Only expand the bounded audio shortlist. One editorial lookup covers both hops.
  const traits = new Map<string, number[]>();
  const nearby = new Map<string, Map<string, number>>();
  const albumIds = seedTraits
    ? [...candidateMap.values()]
        .filter(
          ({ songRow }) => !regional.has(songRow.songId) && sameAlbum(baseSong, buildEntry(songRow))
        )
        .slice(0, 15)
        .map(({ songRow }) => songRow.songId)
    : [];
  await Promise.all(
    [...new Set([...(neighbors?.keys() ?? []), ...albumIds, ...instrumentals])]
      .filter((id) => candidateMap.has(id))
      .map(async (id) => {
        const match = await audioForSeed(indexPath, id, audioIndex);
        if (match?.traits) traits.set(id, match.traits);
        if (match) nearby.set(id, new Map([...match.neighbors].slice(0, 10)));
      })
  );
  const labelIds = new Set([baseSongId, ...ids]);
  // Bound the extra editorial lookup even for dense audio neighborhoods.
  for (const group of nearby.values()) {
    for (const [id, score] of group) if (score >= 0.85) labelIds.add(id);
  }
  const styles = new Map<string, Set<string>>();
  const [similarities, moods] = await Promise.all([
    relatedThemes(baseSongId, ids).catch(() => new Map<string, number>()),
    songMoods([...labelIds], true, styles),
  ]);
  if (alternateMood) moods.set(baseSongId, alternateMood);
  const seedStyles = recordingStyles(seedText, styles.get(baseSongId));
  const probableStyles = seedStyles.size ? seedStyles : neighborStyle(neighbors, styles);
  const worship = worshipRecording(baseSong);
  const seedMood = playbackMood(baseSong.name, moods.get(baseSongId), audioMood(neighbors, moods));
  const peak = Math.max(
    0,
    ...[...(neighbors ?? [])]
      .filter(([id]) => {
        const row = candidateMap.get(id)?.songRow;
        return row && !isVersionOfSeed(row.name, baseSong.name);
      })
      .map(([, value]) => value)
  );
  const seedFamily = composition(baseSong.name);
  const reserve: ScoredItem[] = [];
  const scored: ScoredItem[] = [];

  for (const { songRow, linkStrength } of candidateMap.values()) {
    const entry = buildEntry(songRow);
    const audio = audioMatch(baseSong, entry, neighbors?.get(entry.songId), baseline);
    const related = isRelatedToSeed(entry, baseSong, linkStrength);
    if (
      !matchesLanguage(baseSong.language, entry.language) ||
      isVersionOfSeed(entry.name, baseSong.name) ||
      !hasPlausibleLength(entry, baseSong) ||
      worshipRecording(entry) !== worship ||
      seedFamily === composition(entry.name) ||
      acousticCopy(baseSong.name, entry.name, neighbors?.get(entry.songId) ?? 0) ||
      audio?.duplicate
    ) {
      continue;
    }
    // Devotional seeds already use their own station. Shared film credits cannot cross that boundary.
    const mood = moods.get(entry.songId);
    if (
      regionalPrayer(entry.name + ' ' + entry.albumName) ||
      devotionalCredit(songRow.artistNames) ||
      mood === 'devotional' ||
      devotionalRecording.test(entry.name + ' ' + entry.albumName)
    )
      continue;
    const entryStyles = recordingStyles(
      entry.name + ' ' + entry.albumName,
      styles.get(entry.songId)
    );
    const genre = genreFit(seedStyles, entryStyles);
    // Overlapping scenes often share artists. Require both semantic and acoustic
    // support to cross an explicit editorial style boundary.
    if (
      genre < 0 &&
      !(
        (similarities.get(entry.songId) ?? 0) >= 0.65 &&
        (neighbors?.get(entry.songId) ?? 0) >= 0.9 &&
        (related || !!linkStrength)
      )
    )
      continue;
    const stylePoints =
      genre ||
      (probableStyles.size
        ? genreFit(
            probableStyles,
            entryStyles.size ? entryStyles : neighborStyle(nearby.get(entry.songId), styles)
          ) * 0.5
        : 0);
    const inferred = playbackMood(entry.name, mood, audioMood(nearby.get(entry.songId), moods));
    if (regional.has(entry.songId)) {
      const points = regionalFit(
        baseSong,
        entry,
        seedMood,
        inferred,
        similarities.get(entry.songId)
      );
      if (points > 0)
        reserve.push({
          songId: entry.songId,
          name: entry.name,
          topSinger: entry.singers[0] || 'unknown',
          score: points - 20 + stylePoints * 0.25,
        });
      continue;
    }
    const style = styleMatch(seedMood, seedTraits, traits.get(entry.songId), mood);
    if (seedMood === 'hiphop' && mood === 'party' && !style.aligned) continue;
    const fit =
      moodFit(style.dramatic ? 'workout' : seedMood, inferred) *
      (mood && moods.has(baseSongId) ? 1 : 0.5);
    if (fit < 0) continue;
    const similarity = neighbors?.get(entry.songId);
    const character = traitFit(seedTraits, traits.get(entry.songId));
    const cluster =
      baseSong.language === 'instrumental'
        ? clusterFit(neighbors, nearby.get(entry.songId), seedTraits, traits.get(entry.songId))
        : 0;

    // Composer credits and soundtrack playlists alone cannot establish emotional continuity.
    if (
      sameAlbum(baseSong, entry) &&
      !albumContinuity(
        fit,
        similarity,
        seedTraits,
        traits.get(entry.songId),
        baseSong.language === 'instrumental' &&
          entry.musicDirectors.some((name) => baseSong.musicDirectors.includes(name))
      )
    )
      continue;
    const forceful = (seedTraits?.[0] ?? 0) > 1.25 && (seedTraits?.[4] ?? 0) > 0;
    const intensity = forceful
      ? Math.max(-15, Math.min(18, (traits.get(entry.songId)?.[0] ?? -0.6) * 10))
      : 0;
    const credit = {
      songId: entry.songId,
      name: entry.name,
      album: entry.albumId || entry.albumName,
      topSinger: entry.singers[0] || 'unknown',
    };
    if (instrumentals.has(entry.songId)) {
      const points = instrumentalReserve(baseSong, entry, character, genre > 0 || cluster >= 7);
      if (points) reserve.push({ ...credit, score: points + cluster * 0.5 - 20 });
    }
    if (
      reserveSimilarity(baseSong, entry, similarity) ||
      sparseAudio(
        baseSong,
        entry,
        similarity,
        peak,
        character,
        seedTraits,
        traits.get(entry.songId)
      )
    )
      reserve.push({
        ...credit,
        score:
          similarity! * 10 +
          cluster * 0.5 +
          stylePoints * 0.25 +
          character * 0.25 +
          (entry.isVariant === baseSong.isVariant ? 10 : 0),
      });
    const styleDiscovery =
      style.aligned &&
      (similarity ?? 0) >= 0.85 &&
      baseSong.isVariant === entry.isVariant &&
      baseSong.language === entry.language &&
      character > 0;
    if (!related && !audio?.discover && !styleDiscovery) continue;
    const boost = audio ? audio.bonus + (related ? audio.standout : 0) : 0;
    const baseScore = scoreSong(entry, baseSong, linkStrength) + boost + (styleDiscovery ? 25 : 0);
    if (baseScore < MIN_SCORE_THRESHOLD) continue;
    const score = baseScore + fit;
    if (score < MIN_SCORE_THRESHOLD) continue;

    scored.push({
      ...credit,
      score: Math.max(
        MIN_SCORE_THRESHOLD,
        score +
          stylePoints +
          character +
          cluster +
          intensity +
          style.points +
          12 * (similarities.get(entry.songId) ?? 0)
      ),
    });
  }

  const ranked = fillSparseRanking(scored, reserve, 10);
  // Only expand from a confirmed editorial mood. Inferred energy is too broad for retrieval.
  const label = moods.get(baseSongId);
  if (
    ranked.length >= 10 ||
    baseSong.language === 'instrumental' ||
    !label ||
    label === 'devotional' ||
    worship ||
    !baseSong.language ||
    baseSong.language === 'unknown' ||
    baseSong.isVariant
  )
    return ranked;
  // A station outage must not discard the matches we already have.
  const station = (await stationPool(label, [baseSong.language]).catch(() => [])).slice(0, 50);
  const stationStyles = new Map<string, Set<string>>();
  const dominant = await songMoods(
    station.map((row) => row.songId),
    true,
    stationStyles
  );
  const used = new Set(ranked.map((id) => cleanTitle(candidateMap.get(id)!.songRow.name)));

  const extras = station
    .filter(
      (row) =>
        row.songId !== baseSongId &&
        !candidateMap.has(row.songId) &&
        dominant.get(row.songId) === label &&
        !regionalPrayer(row.name + ' ' + row.albumName) &&
        genreFit(
          seedStyles,
          recordingStyles(row.name + ' ' + row.albumName, stationStyles.get(row.songId))
        ) >= 0 &&
        !used.has(cleanTitle(row.name)) &&
        !isVersionOfSeed(row.name, baseSong.name) &&
        !hasVariantTag(row.name) &&
        hasPlausibleLength(row, baseSong) &&
        !devotionalRecording.test(row.name + ' ' + row.albumName) &&
        !devotionalCredit(row.artistNames) &&
        !worshipRecording({
          name: row.name,
          albumName: row.albumName,
          singers: [row.singer, row.artistNames],
        })
    )
    .map((row) => ({
      songId: row.songId,
      name: row.name,
      topSinger: normalize(row.singer),
      score: row.lists,
    }));
  return [...ranked, ...rankWithDiversity(extras, 10 - ranked.length)];
};

/** Songs that fit after this one, best first, the same for every listener. */
export const getRelatedSongIds = async (baseSongId: string): Promise<string[]> => {
  const { key, neighbors, traits } = await rankingFor(baseSongId);
  const cached = await cache.get<string[]>(key);
  if (cached) return cached;

  const computed = await computeForSong(baseSongId, neighbors, traits);
  if (computed.length > 0) await cache.set(key, computed, cacheTtl());
  return computed;
};

interface PlayNextParams {
  baseSongId: string;
  userId?: number | null;
  limit?: number;
  excludeSongIds?: string[];
  /** Songs skipped quickly this session, which steer away from their artists. */
  skippedSongIds?: string[];
  /** Songs played to the end this session. */
  finishedSongIds?: string[];
  steer?: Steer | null;
}

/** How many candidates steering may reorder before the list is cut to size. */
const STEER_POOL = 60;
/** "Something different" starts from this many other sides of the listener's taste. */
const DIFFERENT_SEEDS = 3;
const DIFFERENT_PER_SINGER = 2;

const songDataFor = async (
  ids: string[],
  language: string
): Promise<Array<Record<string, unknown>>> => {
  if (ids.length === 0) return [];
  const songs = await Song.findAll({
    where: { songId: { [Op.in]: ids } },
    attributes: ['songId', 'songData', 'language'],
    raw: true,
  });
  const dataMap = new Map<string, Record<string, unknown>>();
  for (const s of songs) {
    const data = s.songData as Record<string, unknown>;
    if (
      !matchesLanguage(language, s.language) ||
      !data ||
      (data.language && !matchesLanguage(language, String(data.language)))
    )
      continue;
    dataMap.set(s.songId, data);
  }
  return ids.map((id) => dataMap.get(id)).filter((d): d is Record<string, unknown> => !!d);
};

/** Seeds from the parts of a listener's taste unlike this song, and songs related to them. */
const anotherSide = async (baseSongId: string, profile: ListenerProfile): Promise<string[]> => {
  const seeds = pickSeeds(profile.listens, new Date());
  const ids = [baseSongId, ...seeds.map((seed) => seed.songId)];
  const [facts, moods] = await Promise.all([loadSongFacts(ids), songMoods(ids)]);
  const base = facts.get(baseSongId);
  const kindOf = (id: string) => `${facts.get(id)?.language ?? ''}:${moods.get(id) ?? ''}`;
  const away = seeds
    .filter(
      (seed) =>
        kindOf(seed.songId) !== kindOf(baseSongId) &&
        normalize(facts.get(seed.songId)?.artist) !== normalize(base?.artist)
    )
    .slice(0, DIFFERENT_SEEDS);
  if (away.length === 0) return [];

  const relatedBySeed = new Map<string, string[]>();
  for (const seed of away) relatedBySeed.set(seed.songId, await getRelatedSongIds(seed.songId));
  const fused = fuseRelated(away, relatedBySeed, profile.known).slice(0, STEER_POOL);
  const fusedFacts = await loadSongFacts(fused.map((item) => item.songId));
  const perSinger = new Map<string, number>();
  return fused
    .map((item) => item.songId)
    .filter((id) => {
      const singer = normalize(fusedFacts.get(id)?.artist);
      const count = perSinger.get(singer) ?? 0;
      perSinger.set(singer, count + 1);
      return count < DIFFERENT_PER_SINGER;
    });
};

type QueueAudio = Map<string, Awaited<ReturnType<typeof audioForSeed>>>;
async function loadQueueAudio(rows: Record<string, unknown>[], audio: QueueAudio) {
  if (!indexPath || !isHybridEngine()) return;
  const ids = rows
    .map((row) => String(row.id))
    .filter((id) => !audio.has(id))
    .slice(0, Math.max(0, 50 - audio.size));
  await Promise.all(
    ids.map(async (id) => audio.set(id, await audioForSeed(indexPath, id, audioIndex)))
  );
}

async function sequenceQueue(
  songs: Record<string, unknown>[],
  artistOf: (id: string) => string,
  deferred = new Set<string>(),
  audioContext = new Map<string, Awaited<ReturnType<typeof audioForSeed>>>()
) {
  const vectors = new Map<string, number[]>();
  if (indexPath && isHybridEngine() && songs.length > 1) {
    await Promise.all(
      songs.slice(0, 50).map(async (song) => {
        const id = String(song.id);
        const audio = audioContext.has(id)
          ? audioContext.get(id)
          : await audioForSeed(indexPath, id, audioIndex);
        if (audio?.traits) vectors.set(id, audio.traits);
      })
    );
  }
  return spaceTracks(songs, deferred, vectors, artistOf);
}

export const getPlayNextSongs = async (
  params: PlayNextParams
): Promise<Array<Record<string, unknown>>> => {
  const { baseSongId, userId = null, limit = 20, excludeSongIds = [], steer: request } = params;
  const skipped = [...new Set(params.skippedSongIds)];
  const finished = [...new Set(params.finishedSongIds)];
  const excluded = new Set([baseSongId, ...excludeSongIds, ...skipped, ...finished]);
  const exposureKey = userId && !request ? 'pn:shown:' + userId : null;
  const [cachedIds, profile, shown] = await Promise.all([
    getRelatedSongIds(baseSongId),
    userId ? loadProfile(userId) : null,
    exposureKey ? cache.get<QueueExposure[]>(exposureKey) : null,
  ]);
  let ids = cachedIds.filter((id) => !excluded.has(id));
  if (request === 'different' && profile) {
    const elsewhere = await anotherSide(baseSongId, profile);
    ids = [...new Set([...elsewhere, ...ids])].filter((id) => !excluded.has(id));
  }
  const moodKey = request?.startsWith('mood:') ? request.slice(5) : null;
  if (moodKey) {
    const moods = await songMoods(ids);
    ids = ids.filter((id) => moods.get(id) === moodKey);
    if (ids.length < limit) {
      const station = await moodStation(moodKey, profile, STEER_POOL);
      ids = [...new Set([...ids, ...station.map((song) => String(song.id))])].filter(
        (id) => !excluded.has(id)
      );
    }
  }
  if (!ids.length) return [];
  const facts = await loadSongFacts([...new Set([baseSongId, ...ids, ...skipped, ...finished])]);
  const seed = facts.get(baseSongId);
  if (!seed) return [];
  seed.language = await resolveLanguage(baseSongId, seed.language);
  ids = ids.filter((id) => matchesLanguage(seed.language, facts.get(id)?.language));
  const singerOf = (id: string) => normalize(facts.get(id)?.artist);
  const now = new Date();
  const history = new Map(
    profile?.listens.filter((row) => row.playedCount > 0).map((row) => [row.songId, row])
  );
  const context = contextTaste(
    profile?.listens ?? [],
    new Set([baseSongId, ...ids]),
    facts.get(baseSongId)?.language ?? ''
  );
  const affinity = artistWeights(request ? (profile?.listens ?? []) : context.local, now);
  for (const artist of profile?.taste.artists ?? []) affinity.set(normalize(artist.name), 1);
  const skippedArtists = new Map<string, number>();
  for (const id of skipped) {
    const singer = singerOf(id);
    if (singer) skippedArtists.set(singer, (skippedArtists.get(singer) ?? 0) + 1);
  }
  const candidates = ids.flatMap((songId) => {
    const fact = facts.get(songId);
    if (!fact || isVersionOfSeed(fact.name, seed.name)) return [];
    return [{ songId, name: fact.name }];
  });
  const eligible = personalizePlayNext({
    candidates,
    history,
    now,
    limit: candidates.length,
    familiarShare: request ? undefined : context.familiarShare,
    dislikedIds: profile?.dislikes.songIds ?? new Set(),
    blockedTitles: profile?.dislikes.titles ?? new Set(),
  });
  // The last few completed and skipped songs can steer even an unfamiliar artist.
  const feedback = new Map<string, number>();
  if (indexPath && isHybridEngine() && !request && (skipped.length || finished.length)) {
    const signals = [
      ...finished.slice(0, 3).map((id) => ({ id, weight: 1 })),
      ...skipped.slice(0, 3).map((id) => ({ id, weight: -2 })),
    ];
    const lists = await Promise.all(
      signals.map(({ id }) => audioForSeed(indexPath, id, audioIndex))
    );
    lists.forEach((list, i) => {
      for (const [id, similarity] of list?.neighbors ?? [])
        if (similarity >= 0.88) feedback.set(id, (feedback.get(id) ?? 0) + signals[i]!.weight);
    });
  }
  const taste = new Map<string, number>();
  const audioContext = new Map<string, Awaited<ReturnType<typeof audioForSeed>>>();
  if (!request && indexPath && isHybridEngine()) {
    const signals = new Map((profile?.listens ?? []).map((row) => [row.songId, row]));
    await Promise.all(
      eligible.slice(0, Math.min(50, limit + 12)).map(async (id) => {
        const record = await audioForSeed(indexPath, id, audioIndex);
        audioContext.set(id, record);
        taste.set(id, localTaste(id, seed.language, record?.neighbors, signals));
      })
    );
  }
  const deferred = new Set(
    eligible.filter(
      (id) => recentlyPlayed(history.get(id), now) || (skippedArtists.get(singerOf(id)) ?? 0) >= 2
    )
  );
  const recentQueues = priorQueues(shown ?? [], baseSongId, now.getTime());
  const ranked = steerPlayNext({
    candidates: eligible.map((songId) => ({
      songId,
      singer: singerOf(songId),
      album: normalize(facts.get(songId)?.album),
      mood: moodKey,
      affinity: affinity.get(singerOf(songId)),
      sessionFit:
        Math.max(-5, Math.min(3, feedback.get(songId) ?? 0)) +
        (taste.get(songId) ?? 0) -
        exposurePenalty(recentQueues, songId),
      recent: recentlyPlayed(history.get(songId), now),
    })),
    baseSingers: new Set([singerOf(baseSongId)].filter(Boolean)),
    baseAlbum: normalize(seed?.album),
    skippedArtists,
    finishedArtists: new Set(finished.map(singerOf).filter(Boolean)),
    steer: request ?? null,
  });
  // A blocked collaborator or missing stream shouldn't cost a slot.
  const blocked = profile?.dislikes.artistIds ?? new Set<string>();
  const result: Record<string, unknown>[] = [];
  const titles = new Set<string>([composition(seed.name)]);
  const batch = Math.max(12, limit);
  for (let start = 0; start < ranked.length && result.length < limit; start += batch) {
    const rows = await songDataFor(ranked.slice(start, start + batch), seed.language);
    await loadQueueAudio(rows, audioContext);
    for (const song of withoutBlockedArtists(rows, blocked)) {
      const title = composition(String(song.name ?? song.title ?? ''));
      if (
        !song.id ||
        !title ||
        titles.has(title) ||
        hasAcousticCopy(song, result, audioContext) ||
        !Array.isArray(song.download_url) ||
        !song.download_url.some((url) => url?.link)
      )
        continue;
      titles.add(title);
      result.push(song);
      if (result.length === limit) break;
    }
  }
  const queue =
    request === 'more' || request === 'different'
      ? result
      : await sequenceQueue(result, singerOf, deferred, audioContext);
  if (exposureKey && queue.length)
    await cache.set(
      exposureKey,
      [
        {
          seed: baseSongId,
          ids: queue.slice(0, 5).map((song) => String(song.id)),
          at: now.getTime(),
        },
        ...recentQueues,
      ],
      7200
    );
  return queue;
};

/**
 * Autoplay for a room: songs like the one playing that suit the people in it. Anything one of
 * them disliked is left out, and songs by artists the room plays more move up.
 */
export const getPlayNextForRoom = async ({
  baseSongId,
  listenerIds,
  limit = 10,
  excludeSongIds = [],
}: {
  baseSongId: string;
  listenerIds: number[];
  limit?: number;
  excludeSongIds?: string[];
}): Promise<Array<Record<string, unknown>>> => {
  const excluded = new Set(excludeSongIds);
  const pool = (await getRelatedSongIds(baseSongId)).filter((id) => !excluded.has(id));
  if (!pool.length) return [];
  const facts = await loadSongFacts([baseSongId, ...pool]);
  const seed = facts.get(baseSongId);
  if (!seed) return [];
  seed.language = await resolveLanguage(baseSongId, seed.language);
  const related = pool.filter(
    (id) =>
      matchesLanguage(seed.language, facts.get(id)?.language) &&
      !isVersionOfSeed(facts.get(id)?.name ?? '', seed.name)
  );
  const listeners = listenerIds.slice(0, MAX_ROOM_LISTENERS);
  if (!related.length) return [];

  const profiles = await Promise.all(listeners.map((id) => loadProfile(id)));

  const now = new Date();
  const affinities = profiles.map((profile) => artistWeights(profile.listens, now));
  const ranked = related
    .filter((id) =>
      profiles.every(
        (profile) =>
          !profile.dislikes.songIds.has(id) &&
          !profile.dislikes.titles.has(cleanTitle(facts.get(id)?.name ?? ''))
      )
    )
    .map((id, index) => {
      const singer = normalize(facts.get(id)?.artist);
      const fit =
        affinities.reduce((sum, weights) => sum + (weights.get(singer) ?? 0), 0) /
        Math.max(1, affinities.length);
      return { id, value: -index + ROOM_FIT_POINTS * fit };
    })
    .sort((a, b) => b.value - a.value)
    .map((item) => item.id);
  // Nobody here gets an artist they blocked.
  const blocked = new Set(profiles.flatMap((profile) => [...profile.dislikes.artistIds]));
  const queue: Record<string, unknown>[] = [];
  const audioContext: QueueAudio = new Map();
  const families = new Set([composition(seed.name)]);
  const batch = Math.max(12, limit);
  for (let start = 0; start < ranked.length && queue.length < limit; start += batch) {
    const rows = await songDataFor(ranked.slice(start, start + batch), seed.language);
    await loadQueueAudio(rows, audioContext);
    for (const song of withoutBlockedArtists(rows, blocked)) {
      const family = composition(String(song.name ?? song.title ?? ''));
      if (!family || families.has(family) || hasAcousticCopy(song, queue, audioContext)) continue;
      families.add(family);
      queue.push(song);
    }
  }
  return sequenceQueue(
    queue.slice(0, limit),
    (id) => normalize(facts.get(id)?.artist),
    new Set(),
    audioContext
  );
};

export const rebuildAllPlayNext = async (): Promise<{ processed: number; total: number }> => {
  const allSongs = await Song.findAll({ attributes: ['songId'], raw: true });
  const total = allSongs.length;
  let processed = 0;
  const BATCH = 20;

  for (let i = 0; i < total; i += BATCH) {
    const batch = allSongs.slice(i, i + BATCH);
    await Promise.all(
      batch.map(async ({ songId }) => {
        const { key, neighbors, traits } = await rankingFor(songId);
        const ids = await computeForSong(songId, neighbors, traits);
        if (ids.length > 0) {
          await cache.set(key, ids, cacheTtl());
        }
        processed++;
      })
    );
    console.log(`[PlayNext] Rebuilt ${processed}/${total}`);
  }

  await cache.set('playnext:last_rebuild', Date.now(), CACHE_TTL);
  console.log(`[PlayNext] Rebuild complete: ${processed} songs processed`);
  return { processed, total };
};

export const invalidateSong = async (songId: string): Promise<void> => {
  await Promise.all([
    cache.del((await rankingFor(songId)).key),
    cache.del('pn:language:1:' + songId),
  ]);
};
