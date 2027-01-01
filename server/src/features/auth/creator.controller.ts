import type { RequestHandler } from 'express';
import { CreatorProfile } from '@/models/creator-profile.model';
import { getActiveEntitlement } from '@/services/entitlement.service';
import {
  creatorReport,
  profileExtras,
  reserveIntro,
  recordCreatorEvent,
  options,
} from './services/creator.service';

export const extras: RequestHandler = async (req, res) => {
  res.json(await profileExtras(req.user!.userid));
};
export const changeStyle: RequestHandler = async (req, res) => {
  const userid = req.user!.userid;
  const field = req.body?.field;
  const value = req.body?.value;
  if (
    (field !== 'title' && field !== 'motion' && field !== 'theme') ||
    (value !== '' && !options[field as keyof typeof options].includes(value))
  ) {
    res.sendStatus(400);
    return;
  }
  if (!(await getActiveEntitlement(userid, 'PRO'))) {
    res.sendStatus(403);
    return;
  }
  await CreatorProfile.upsert({ userid, [field]: value || null });
  res.sendStatus(204);
};
export const trackCreator: RequestHandler = async (req, res) => {
  const event = req.body?.event;
  if (event === 'reserve') {
    res.json({ first: await reserveIntro(req.user!.userid) });
    return;
  }
  if (!['impression', 'dismissal', 'portfolio', 'support'].includes(event)) {
    res.sendStatus(400);
    return;
  }
  res.json({ first: await recordCreatorEvent(req.user!.userid, event) });
};
export const report: RequestHandler = async (_req, res) => {
  res.json(await creatorReport());
};
