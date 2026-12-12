import { Router } from 'express';
import { requirePermission } from '@/middleware/admin.middleware';
import { authMiddleware } from '@/middleware/auth.middleware';
import { getAccess, requireAccess, updateAccess } from './assistant.controller';

export const assistantRouter: Router = Router();
assistantRouter.use('/assistant', authMiddleware);
assistantRouter.get('/assistant/access', getAccess);
assistantRouter.put('/assistant/access', requirePermission('assistant.manage'), updateAccess);
assistantRouter.use('/assistant', requireAccess);
