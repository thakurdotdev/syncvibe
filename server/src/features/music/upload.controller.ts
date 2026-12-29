import { penduAudio, songPage, searchPendu } from './services/pendujatt.service';
import { createRateLimiter } from '@/utils/rate-limiter';
import { romanizeLyrics, ConversionInputError } from './services/romanize.service';
import { isRecordingAlbum, maxMusicBytes, validMusicSize } from './services/upload.logic';
import { searchYoutube, videoId, youtubeAudio, YoutubeError } from './services/youtube.service';
import type { RequestHandler } from 'express';
import { audiusId } from './services/audius.logic';
import multer from 'multer';
import {
  findTracks,
  checkRecording,
  recording,
  findStreams,
  updatePublishedLyrics,
  findUploadLyrics,
  findAlbums,
  fullAlbum,
  publishTrack,
  prepareMusicUpload,
  publishStaged,
  UploadError,
} from './services/upload.service';

const receive = multer({
  limits: { fileSize: maxMusicBytes, files: 1, fields: 3, fieldSize: 128 },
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
  if (req.params.kind === 'catalog' && q && validId(req.query.trackId)) {
    try {
      res.json({ data: await checkRecording(req.query.trackId, q) });
    } catch {
      res.status(502).json({ message: 'Catalog check unavailable' });
    }
    return;
  }
  if (req.params.kind === 'pendujatt' && q) {
    try {
      res.json({ data: await searchPendu(q) });
    } catch {
      res.status(502).json({ message: 'PenduJatt search unavailable' });
    }
    return;
  }
  if (req.params.kind === 'lyrics' && validId(q)) {
    try {
      res.json({ data: await findUploadLyrics(q) });
    } catch {
      res.status(502).json({ message: 'Lyrics search unavailable. Try again.' });
    }
    return;
  }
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

export const signMusicUpload: RequestHandler = async (req, res) => {
  const { trackId, size, authorized } = req.body ?? {};
  if (!validId(trackId) || !validMusicSize(size) || authorized !== true) {
    res.status(400).json({ message: 'Confirm permission and choose an MP3 up to 32 MB' });
    return;
  }
  res.set('Cache-Control', 'private, no-store');
  try {
    res.json({ data: await prepareMusicUpload(req.user!.userid, trackId, size) });
  } catch (error) {
    if (error instanceof UploadError) res.status(400).json({ message: error.message });
    else res.status(502).json({ message: 'Could not prepare the upload. Try again.' });
  }
};

// Keep multipart requests working for tabs opened before the direct upload rollout.
export const publishUpload: RequestHandler = async (req, res) => {
  const {
    trackId,
    albumId = '',
    authorized,
    lyrics,
    uploadId,
    audiusId: streamId,
  } = req.body ?? {};
  if (
    [req.file, streamId, uploadId].filter((source) => source !== undefined).length !== 1 ||
    (streamId !== undefined && !audiusId(streamId)) ||
    !validId(trackId) ||
    (albumId !== '' && !validId(albumId) && !isRecordingAlbum(albumId)) ||
    (authorized !== 'true' && authorized !== true)
  ) {
    res.status(400).json({ message: 'Choose a recording and confirm permission to share it' });
    return;
  }
  try {
    const data =
      uploadId !== undefined
        ? await publishStaged(req.user!.userid, trackId, albumId, uploadId, lyrics)
        : await publishTrack(
            trackId,
            albumId,
            req.file ? { audio: req.file.buffer } : { audiusId: streamId },
            lyrics
          );
    if (!res.headersSent) res.status(201).json({ data });
  } catch (error) {
    if (res.headersSent) return;
    if (error instanceof UploadError) res.status(400).json({ message: error.message });
    else
      res.status(502).json({ message: 'Could not verify or publish the recording. Please retry.' });
  }
};

export const getAlbum: RequestHandler = async (req, res) => {
  const id = req.params.id;
  if (!validId(id) && !isRecordingAlbum(id)) {
    res.sendStatus(400);
    return;
  }
  try {
    res.json({ data: await fullAlbum(id) });
  } catch (error) {
    res.sendStatus(error instanceof UploadError ? 404 : 502);
  }
};

// A single conversion at a time bounds memory on the API host.
let importing = false;
export const youtubeImport: RequestHandler = async (req, res) => {
  const { trackId, url, permitted } = req.body ?? {};
  const search = url === undefined;
  if (!validId(trackId) || (!search && (permitted !== true || !videoId(url)))) {
    res
      .status(400)
      .json({ message: 'Choose a YouTube video and confirm permission to download it.' });
    return;
  }
  if (importing) {
    res.status(429).json({ message: 'Another YouTube request is running. Try again shortly.' });
    return;
  }
  importing = true;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), search ? 24000 : 90000);
  // Only this admin route can outlast the normal 30s timer. Cancel its processes on disconnect.
  req.clearTimeout();
  res.once('close', () => stop.abort());
  res.set('Cache-Control', 'private, no-store');
  try {
    const track = await recording(trackId);
    if (search) res.json({ data: await searchYoutube(track, stop.signal) });
    else res.type('audio/mpeg').send(await youtubeAudio(track, url, stop.signal));
  } catch (err) {
    if (res.destroyed || res.headersSent) return;
    if (err instanceof YoutubeError) res.status(400).json({ message: err.message });
    else if ((err as NodeJS.ErrnoException).code === 'ENOENT')
      res.status(503).json({ message: 'The server needs yt-dlp and FFmpeg for YouTube imports.' });
    else
      res.status(502).json({
        message: search
          ? 'YouTube search unavailable. Paste a video link or choose an MP3.'
          : 'Could not import this video. Check availability or use an MP3.',
      });
  } finally {
    clearTimeout(timer);
    importing = false;
  }
};

const allowConversion = createRateLimiter({ limit: 12, windowMs: 60 * 60 * 1000 });
export const convertLyrics: RequestHandler = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  if (!allowConversion(req.user!.userid)) {
    res.status(429).json({ message: 'Conversion limit reached. Try again later.' });
    return;
  }
  try {
    res.json({ data: await romanizeLyrics(req.body?.lyrics) });
  } catch (error) {
    if (error instanceof ConversionInputError) res.status(400).json({ message: error.message });
    else
      res
        .status(502)
        .json({ message: 'Could not convert all lines. Your lyrics are unchanged. Please retry.' });
  }
};

export const editLyrics: RequestHandler = async (req, res) => {
  const { songId, original, lyrics, authorized } = req.body ?? {};
  if (
    typeof songId !== 'string' ||
    !/^[-\w]{1,64}$/.test(songId) ||
    typeof original !== 'string' ||
    authorized !== true
  ) {
    res.status(400).json({ message: 'Choose a song and confirm permission to share its lyrics.' });
    return;
  }
  try {
    const data = await updatePublishedLyrics(songId, original, lyrics);
    if (!data)
      res.status(409).json({ message: 'The saved lyrics changed. Reload before editing again.' });
    else res.json({ data });
  } catch (error) {
    if (error instanceof UploadError) res.status(400).json({ message: error.message });
    else res.status(502).json({ message: 'Could not save lyrics. Please retry.' });
  }
};

const allowPendu = createRateLimiter({ limit: 20, windowMs: 60 * 60 * 1000 });
export const importPendu: RequestHandler = async (req, res) => {
  const page = songPage(req.body?.url);
  const id = req.body?.trackId;
  if (!page || !validId(id)) {
    res.status(400).json({ message: 'Paste an HTTPS PenduJatt song page.' });
    return;
  }
  if (!allowPendu(req.user!.userid)) {
    res.status(429).json({ message: 'Too many PenduJatt imports. Try again later.' });
    return;
  }
  try {
    const track = await recording(id);
    const bytes = await penduAudio(page, Math.round(track.trackTimeMillis / 1000));
    if (res.headersSent) return;
    if (!bytes)
      res
        .status(400)
        .json({ message: 'The MP3 is invalid or its length does not match this recording.' });
    else res.set('Cache-Control', 'private, no-store').type('audio/mpeg').send(bytes);
  } catch {
    if (!res.headersSent)
      res.status(502).json({
        message: 'PenduJatt download unavailable. Check the song page or choose an MP3 file.',
      });
  }
};
