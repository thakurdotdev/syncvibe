import type { RequestHandler } from 'express';
import { accessFor, setAccess } from './services/access.service';

export const getAccess: RequestHandler = async (req, res) => {
  res.set('Cache-Control', 'private, no-store').json(await accessFor(req.user!));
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
