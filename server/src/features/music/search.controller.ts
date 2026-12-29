import { privateRequest } from '../assistant/services/privacy.logic';
import { inferDescription } from './services/themes.service';
import { readRequest, themeSelection } from '../assistant/services/music.logic';
import { artistName } from '../assistant/services/resolve.logic';
import { discoverByTheme } from '../assistant/services/select.service';
import { themeLabel, themesOf } from './services/themes.logic';
import type { Request, Response } from 'express';
import { localCandidates } from './services/search.service';
import { rankSearch, words, type SearchSong } from './services/search.logic';
import { getTaste } from './services/taste.service';
import { Song } from '@/models/index';
import { boundedInt } from '@/utils/helpers';

const SONG_API_URL = process.env.SONG_API_URL || 'https://song.thakur.dev';

const EXTERNAL_TIMEOUT_MS = 3_000;
const MAX_QUERY_LENGTH = 100;

async function fetchExternalSearch(
  query: string,
  limit = 30
): Promise<Array<Record<string, unknown>>> {
  try {
    const url = `${SONG_API_URL}/search/songs?q=${encodeURIComponent(query)}&limit=${limit}`;
    // Results from our own catalog shouldn't wait long on a slow song API.
    const response = await fetch(url, { signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = (await response.json()) as Record<string, unknown>;
    const results = (data?.data as Record<string, unknown>)?.results;
    return Array.isArray(results) ? results.filter((song) => song?.id) : [];
  } catch (err) {
    console.error('[SearchController] External search failed:', (err as Error).message);
    return [];
  }
}

export const searchSongs = async (req: Request, res: Response): Promise<void> => {
  try {
    const raw = typeof req.query.q === 'string' ? req.query.q.slice(0, MAX_QUERY_LENGTH) : '';
    const searchLimit = boundedInt(req.query.limit, 20, 50);
    const page = boundedInt(req.query.page, 1, 100);

    if (!raw.trim()) {
      res.status(400).json({ error: 'Search query is required' });
      return;
    }

    const query = raw.trim();
    const offset = (page - 1) * searchLimit;
    const q = words(query);
    if (!q) {
      res.json({ status: 'success', data: { songs: [], count: 0, suggestions: [], matches: {} } });
      return;
    }
    res.set('Cache-Control', 'private, no-store');
    const about = query.match(/\b(?:songs|tracks|music) about (.+)$/i)?.[1];
    let descriptive = themeSelection(query);
    if (
      !descriptive &&
      about &&
      about.length >= 8 &&
      !privateRequest(query) &&
      !/\b(?:by|liked|without|excluding|no|my)\b/i.test(about)
    ) {
      const inferred = await inferDescription(about);
      if (inferred.length) descriptive = themeSelection(query, inferred);
    }
    // Free-form phrases may also be titles or remembered lyrics. Give literal matches
    // priority, then fill the rest with songs on the same subject.
    const implicit =
      !descriptive &&
      !/\b(songs|tracks|music|gaane|gane|by|from)\b/i.test(query) &&
      q.split(' ').length >= 4 &&
      themesOf(query).length >= 2;
    if (implicit) descriptive = themeSelection('songs about ' + query);
    if (descriptive?.themes) {
      const limit = readRequest(query)?.count ?? 300;
      const [songs, literal] = await Promise.all([
        discoverByTheme(req.user?.userid, {
          ...descriptive,
          artists: descriptive.artists.map(artistName),
          limit,
        }),
        implicit ? localCandidates(query, 80) : Promise.resolve([]),
      ]);
      const exact = rankSearch(q, literal).ranked.filter((r) => r.match || r.score >= 115);
      const ids = new Set(exact.map((r) => String(r.song.id)));
      const combined = [
        ...exact.map((r) => r.song),
        ...songs.filter((s) => !ids.has(String(s.id))),
      ];
      const pageSongs = combined.slice(offset, offset + searchLimit);
      const matches = Object.fromEntries(
        exact
          .slice(offset, offset + searchLimit)
          .filter((r) => r.match)
          .map((r) => [String(r.song.id), r.match])
      );
      res.json({
        status: 'success',
        data: {
          songs: pageSongs,
          count: pageSongs.length,
          interpretation: exact.length ? undefined : themeLabel(descriptive.themes[0]!),
          suggestions: [],
          matches,
        },
      });
      return;
    }
    const external =
      q.length < 3 || about || privateRequest(query)
        ? Promise.resolve([])
        : fetchExternalSearch(query, 50);
    const [local, taste] = await Promise.all([
      localCandidates(query, offset + searchLimit).catch((error: Error) => {
        console.warn('[Search] Catalog unavailable:', error.message);
        return [];
      }),
      req.user ? getTaste(req.user.userid).catch(() => undefined) : undefined,
    ]);
    // Keep a slow provider off the critical path when the catalog has relevant hits.
    const preliminary = rankSearch(q, local, taste);
    const remote = preliminary.ranked.length
      ? await Promise.race([
          external,
          new Promise<SearchSong[]>((resolve) => setTimeout(() => resolve([]), 180)),
        ])
      : await external;
    const { ranked, suggestions } = remote.length
      ? rankSearch(
          q,
          [...local, ...remote.map((song, externalRank) => ({ song, externalRank }))],
          taste
        )
      : preliminary;
    const results = ranked.slice(offset, offset + searchLimit);
    if (page === 1) {
      // A late response still enriches the catalog for the next search.
      const known = new Set(local.map(({ song }) => String(song.id)));
      void external
        .then((songs) => Song.bulkGetOrCreate(songs.filter((song) => !known.has(String(song.id)))))
        .catch((err: Error) => {
          console.error('[Search] Background save failed:', err.message);
        });
    }
    res.json({
      status: 'success',
      data: {
        songs: results.map((r) => r.song),
        count: results.length,
        suggestions,
        matches: Object.fromEntries(
          results.filter((r) => r.match).map((r) => [String(r.song.id), r.match])
        ),
      },
    });
  } catch (error) {
    console.error('Error in searchSongs:', error);
    res.status(500).json({ error: 'Failed to search songs' });
  }
};
