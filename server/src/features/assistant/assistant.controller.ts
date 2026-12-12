import { boundedInt } from '@/utils/helpers';
import { privateRequest } from './services/privacy.logic';
import { catalogRanker } from './services/ranking.service';
import { searchWithGroq } from './services/groq.service';
import { resolveMusic } from './services/resolve.logic';
import { searchAssistantCatalog, musicSelector } from './services/select.service';
import type { RequestHandler } from 'express';
import { accessFor, setAccess } from './services/access.service';

export const getAccess: RequestHandler = async (req, res) => {
  res
    .set('Cache-Control', 'private, no-store')
    .json({ ...(await accessFor(req.user!)), aiAvailable: Boolean(process.env.GROQ_API_KEY) });
};

export const updateAccess: RequestHandler = async (req, res) => {
  const everyone = req.body?.everyone;
  if (typeof everyone !== 'boolean') {
    res.status(400).json({ message: 'Choose who can use the assistant.' });
    return;
  }
  await setAccess(req.user!.userid, everyone);
  res.json({ everyone, allowed: true });
};

export const requireAccess: RequestHandler = async (req, res, next) => {
  if (!(await accessFor(req.user!)).allowed) {
    res.status(403).json({ message: 'Assistant access is restricted to admins.' });
    return;
  }
  next();
};

export const music: RequestHandler = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const text = req.body?.text;
  if (typeof text !== 'string' || !text.trim() || text.length > 300) {
    res.status(400).json({ message: 'Enter a music request up to 300 characters.' });
    return;
  }
  try {
    const ai = req.body?.useAI === true && Boolean(process.env.GROQ_API_KEY);
    const result = await resolveMusic(
      text,
      musicSelector(req.user!.userid, ai ? catalogRanker(AbortSignal.timeout(7200)) : undefined),
      ai ? searchWithGroq : undefined
    );
    if (!result) {
      res.status(422).json({ message: 'Try a song title, artist or mood.' });
      return;
    }
    res.json(result);
  } catch {
    res.status(503).json({ message: 'Music search is unavailable. Try again shortly.' });
  }
};

// Keep spoken queries out of URL logs and never forward them to external search.
export const search: RequestHandler = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const { q, limit, page } = req.body ?? {};
  if (typeof q !== 'string' || !q.trim() || q.length > 100 || privateRequest(q)) {
    res.status(400).json({ message: 'Enter a song, artist or album.' });
    return;
  }
  const size = boundedInt(limit, 20, 50);
  try {
    const songs = await searchAssistantCatalog(
      req.user!.userid,
      q.trim().toLowerCase(),
      size,
      (boundedInt(page, 1, 100) - 1) * size
    );
    res.json({ status: 'success', data: { songs, count: songs.length } });
  } catch {
    res.status(503).json({ message: 'Music search is unavailable. Try again shortly.' });
  }
};
