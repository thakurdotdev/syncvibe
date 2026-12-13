import { rateLimit } from 'express-rate-limit';
import { Router } from 'express';
import { requirePermission } from '@/middleware/admin.middleware';
import { authMiddleware } from '@/middleware/auth.middleware';
import {
  search,
  routine,
  refine,
  mix,
  saveMix,
  plan,
  music,
  getAccess,
  requireAccess,
  updateAccess,
} from './assistant.controller';

export const assistantRouter: Router = Router();
assistantRouter.use('/assistant', authMiddleware);
assistantRouter.get('/assistant/access', getAccess);
assistantRouter.put('/assistant/access', requirePermission('assistant.manage'), updateAccess);
assistantRouter.use('/assistant', requireAccess);
const searchLimit = rateLimit({
  windowMs: 60000,
  limit: 10,
  keyGenerator: (req) => String(req.user!.userid),
  message: { message: 'Too many requests. Try again in a minute.' },
});
assistantRouter.post('/assistant/plan', searchLimit, plan);
assistantRouter.post('/assistant/music', searchLimit, music);
assistantRouter.post('/assistant/routine', searchLimit, routine);
assistantRouter.post('/assistant/mix', searchLimit, mix);
assistantRouter.post('/assistant/playlist', searchLimit, saveMix);
assistantRouter.post('/assistant/refine', searchLimit, refine);
assistantRouter.post('/assistant/search', searchLimit, search);
