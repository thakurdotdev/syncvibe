import type { RequestHandler } from 'express';
import { audiusId } from './services/audius.logic';
import multer from 'multer';
import {
  findTracks,
  findStreams,
  findAlbums,
  fullAlbum,
  publishTrack,
  UploadError,
} from './services/upload.service';

const receive = multer({
  limits: { fileSize: 32 * 1024 * 1024, files: 1, fields: 3, fieldSize: 128 },
}).single('audio');
export const receiveAudio: RequestHandler = (req, res, next) => {
  receive(req, res, (error) => {
    if (error) res.status(400).json({ message: 'Send one MP3 up to 32 MB' });
    else next();
  });
};

const validId = (id: unknown): id is string => typeof id === 'string' && /^\d{1,18}$/.test(id);

export const searchUpload: RequestHandler = async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
  if (req.params.kind === 'audius' && validId(q)) {
    try {
      res.json({ data: await findStreams(q) });
    } catch {
      res.status(502).json({ message: 'Audius search unavailable' });
    }
    return;
  }
  if (!q || !['albums', 'tracks'].includes(String(req.params.kind))) {
    res.status(400).json({ message: 'Enter a search term' });
    return;
  }
  try {
    res.json({ data: req.params.kind === 'albums' ? await findAlbums(q) : await findTracks(q) });
  } catch {
    res.status(502).json({ message: 'Search unavailable. Please retry.' });
  }
};

export const publishUpload: RequestHandler = async (req, res) => {
  const { trackId, albumId = '', authorized, audiusId: streamId } = req.body ?? {};
  if (
    (req.file ? streamId !== undefined : !audiusId(streamId)) ||
    !validId(trackId) ||
    (albumId !== '' && !validId(albumId)) ||
    authorized !== 'true'
  ) {
    res.status(400).json({ message: 'Choose a recording and confirm permission to share it' });
    return;
  }
  try {
    res.status(201).json({
      data: await publishTrack(
        trackId,
        albumId,
        req.file ? { audio: req.file.buffer } : { audiusId: streamId }
      ),
    });
  } catch (error) {
    if (error instanceof UploadError) res.status(400).json({ message: error.message });
    else res.status(502).json({ message: 'Could not publish the track. Please retry.' });
  }
};

export const getAlbum: RequestHandler = async (req, res) => {
  const id = req.params.id;
  if (!validId(id)) {
    res.sendStatus(400);
    return;
  }
  try {
    res.json({ data: await fullAlbum(id) });
  } catch {
    res.sendStatus(502);
  }
};
