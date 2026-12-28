import { homeListens } from '../music/services/recommendation.scoring';
import { neuralCandidates } from './services/neural.service';
import { getIO } from '@/utils/socket-emitter';
import { turnId } from './services/turn';
import { withinTurn, withTurn } from './services/turn';
import { listConversations } from '../chat/services/conversation.service';
import { measure } from './services/timing';
import { agentContext } from './services/agent.context';
import { listSavedRooms } from '../rooms/services/saved-rooms.service';
import { providerRetrySeconds } from './services/groq.service';
import { assistantPlan } from './services/agent.service';
import { boundedInt } from '@/utils/helpers';
import { privateRequest } from './services/privacy.logic';
import type { Selection } from './services/music.logic';
import { catalogRanker } from './services/ranking.service';
import { planMusic } from './services/planner.service';
import { saveSelection } from './services/playlist.service';
import { sequenceSelection } from './services/sequence.logic';
import { refineSelection } from './services/refine.logic';
import { AmbiguousTrack, resolveMusic } from './services/resolve.logic';
import {
  searchAssistantCatalog,
  musicSelector,
  requestProfile,
  selectRoutine,
} from './services/select.service';
import type { RequestHandler } from 'express';
import { accessFor, setAccess } from './services/access.service';

export const getAccess: RequestHandler = async (req, res) => {
  res.set('Cache-Control', 'private, no-store').json({
    ...(await accessFor(req.user!)),
    aiAvailable: Boolean(process.env.GROQ_API_KEY),
    agentAvailable: Boolean(process.env.GROQ_API_KEY),
  });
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
  const access = await accessFor(req.user!);
  if (!access.allowed) {
    res.status(403).json({ message: 'Assistant access is restricted to admins.' });
    return;
  }
  res.locals.ownerMode = access.ownerMode;
  next();
};

function titleAlternatives(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 4) return [];
  return value.filter(
    (title): title is string =>
      typeof title === 'string' &&
      title.length >= 6 &&
      title.length <= 80 &&
      /^[\p{L}\p{M} '’-]+$/u.test(title) &&
      !privateRequest(title)
  );
}

export const music: RequestHandler = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const text = req.body?.text;
  if (typeof text !== 'string' || !text.trim() || text.length > 300) {
    res.status(400).json({ message: 'Enter a music request up to 300 characters.' });
    return;
  }
  try {
    const ai = req.body?.useAI === true && Boolean(process.env.GROQ_API_KEY);
    const result = await (ai ? planMusic : resolveMusic)(
      text,
      musicSelector(
        req.user!.userid,
        ai ? catalogRanker(AbortSignal.timeout(7200)) : undefined,
        titleAlternatives(req.body.titleAlternatives)
      )
    );
    if (!result) {
      res.status(422).json({ message: 'Try a song title, artist or mood.' });
      return;
    }
    res.json(result);
  } catch (error) {
    if (error instanceof AmbiguousTrack) {
      res.status(422).json({ reason: 'ambiguous_track', searched: true });
      return;
    }
    res.status(503).json({ message: 'Music search is unavailable. Try again shortly.' });
  }
};

export const routine: RequestHandler = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const result = await selectRoutine(req.user!.userid, req.body?.filters);
    if (!result) {
      res.status(422).json({ message: 'Invalid routine filters.' });
      return;
    }
    res.json(result);
  } catch {
    res.status(503).json({ message: 'Routine music unavailable.' });
  }
};

export const mix: RequestHandler = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const filters = sequenceSelection(req.body?.description);
  if (!filters) {
    res.status(422).json({ message: 'Unsupported music selection.' });
    return;
  }
  try {
    const songs = await musicSelector(req.user!.userid)(
      filters,
      filters.artists.length ? 'exactArtist' : undefined,
      [],
      true
    );
    res.json({ filters, songs });
  } catch {
    res.status(503).json({ message: 'Music search is unavailable.' });
  }
};

export const saveMix: RequestHandler = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const saved = await saveSelection(req.user!.userid, req.body);
    if (!saved) {
      res.status(422).json({ message: 'Could not save this selection.' });
      return;
    }
    res.json(saved);
  } catch {
    res.status(503).json({ message: 'Playlist save unavailable.' });
  }
};

export const refine: RequestHandler = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const filters = refineSelection(req.body?.filters, req.body?.change, req.body?.sourcePlaylistId);
  if (!filters) {
    res.status(422).json({ message: 'Unsupported selection change.' });
    return;
  }
  try {
    const select = musicSelector(req.user!.userid);
    const songs = await select(
      { ...filters, sourcePlaylistId: req.body.sourcePlaylistId },
      filters.artists.length ? 'exactArtist' : undefined,
      [],
      req.body.change.field === 'artist'
    );
    res.json({ filters, songs });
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

export const recipientCandidates: RequestHandler = async (req, res) => {
  const chats = await listConversations(req.user!.userid);
  res.set('Cache-Control', 'private, no-store').json({
    conversations: chats.map(({ id, peer, blocked, archived, lastMessageAt, lastMessage }) => ({
      id,
      peer: { userid: peer.userid, name: peer.name },
      blocked,
      archived,
      lastMessageAt,
      lastMessage: lastMessage ? { id: lastMessage.id } : null,
    })),
  });
};

export const plan: RequestHandler = (req, res) =>
  withTurn(req.body?.turnId, async () => {
    res.set('Cache-Control', 'private, no-store');
    const { text, shareRequest } = req.body ?? {};
    if (typeof text !== 'string' || shareRequest !== true || !text.trim() || text.length > 300) {
      res.status(400).json({ message: 'Invalid assistant request.' });
      return;
    }
    if (!process.env.GROQ_API_KEY) {
      res.sendStatus(503);
      return;
    }
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    const id = turnId();
    const candidate =
      typeof req.body.socketId === 'string'
        ? getIO()?.sockets.sockets.get(req.body.socketId)
        : undefined;
    const socket =
      candidate &&
      req.sessionId &&
      candidate.data.identity?.sessionId === req.sessionId &&
      candidate.data.identity.userId === req.user!.userid
        ? candidate
        : undefined;
    const cancel = (turn: unknown) => {
      if (turn === id) controller.abort();
    };
    socket?.on('assistant:cancel', cancel);
    res.once('close', () => socket?.off('assistant:cancel', cancel));
    const done = measure('plan');
    res.once('finish', () => done(res.statusCode));
    const interactive = req.body.planVersion === 4;
    const contextual =
      res.locals.ownerMode === true &&
      (req.body.planVersion === 3 || (interactive && req.body.useOwnerContext === true));
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(interactive ? (contextual ? 9000 : 6500) : contextual ? 20000 : 8000),
    ]);
    let searched = false;
    try {
      const titles = titleAlternatives(req.body.titleAlternatives);
      const getProfile = requestProfile(req.user!.userid);
      const review = new WeakMap<Selection, Record<string, unknown>[]>();
      const trackSearch =
        (select: ReturnType<typeof musicSelector>) =>
        (...args: Parameters<typeof select>) => {
          signal.throwIfAborted();
          if (!searched) socket?.emit('assistant:resolving', id);
          searched = true;
          return select(...args);
        };
      const result = await withinTurn(signal, () =>
        assistantPlan(
          text,
          trackSearch(
            musicSelector(req.user!.userid, catalogRanker(signal), titles, getProfile, review)
          ),
          signal,
          () => listSavedRooms(req.user!.userid),
          trackSearch(musicSelector(req.user!.userid, undefined, titles, getProfile)),
          interactive || req.body.planVersion === 2 || req.body.planVersion === 3,
          interactive ? contextual : res.locals.ownerMode === true,
          contextual ? agentContext(req.user!.userid, req.body.context, getProfile) : undefined,
          interactive
            ? {
                hasSelection: req.body.hasSelection === true,
                semantic: req.body.semantic === true,
                suggestions:
                  req.body.semantic === true
                    ? async (filters) => {
                        const matches = review.get(filters);
                        if (matches?.length) return matches;
                        const candidateIds = await neuralCandidates(filters.title!, titles, signal);
                        if (!candidateIds.length || signal.aborted) return [];
                        return musicSelector(
                          req.user!.userid,
                          undefined,
                          [],
                          getProfile
                        )({ ...filters, candidateIds });
                      }
                    : undefined,
                canFindSimilar: req.body.canFindSimilar === true,
                musicReply: req.body.musicReply,
                previous: contextual ? req.body.context?.previous : undefined,
              }
            : undefined
        )
      );
      if (interactive && (!result || result.kind === 'failure')) {
        const reason = signal.aborted ? 'unavailable' : (result?.reason ?? 'unsupported');
        const retry = reason === 'unavailable' ? providerRetrySeconds() : 0;
        if (retry) res.set('Retry-After', String(retry));
        res.status(reason === 'unavailable' ? 503 : 422).json({ reason, searched });
        return;
      }
      if (!result) {
        res.status(422).json({ message: 'No matching action or music.' });
        return;
      }
      // Only return evidence for this resolved track, never the listener's history.
      if (
        interactive &&
        result.kind === 'music' &&
        result.filters.title &&
        !result.preview &&
        !result.destination &&
        !result.sleepMinutes &&
        !result.filters.playlist &&
        result.songs.length === 1
      ) {
        const id = String(result.songs[0]!.id);
        const { listens } = await getProfile();
        if (homeListens(listens.filter((item) => item.songId === id)).length) {
          res.json({ ...result, familiarSongId: id });
          return;
        }
      }
      res.json(result);
    } catch (error) {
      if (error instanceof AmbiguousTrack) {
        res.status(422).json({ reason: 'ambiguous_track', searched: true });
        return;
      }
      res.status(503).json({ message: 'Assistant unavailable.', ...(interactive && { searched }) });
    }
  });
