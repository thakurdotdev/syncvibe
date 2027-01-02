import { getBilling, changeBilling } from '@/features/payment/billing.controller';
import { listThemes, saveTheme } from '@/features/auth/themes.controller';
import { rateLimit } from 'express-rate-limit';
import { Router } from 'express';
import { authMiddleware } from '@/middleware/auth.middleware';
import { requirePermission } from '@/middleware/admin.middleware';
import {
  getReleases,
  deleteReleases,
  deleteSession,
  getFeedback,
  postFeedback,
  patchFeedback,
  deleteSessions,
  deleteUser,
  getActivity,
  getLiveStats,
  getAdminMe,
  getAuditLog,
  getCrashDetail,
  getCrashes,
  getDashboardStats,
  getUser,
  getUsers,
  postResetProfile,
  postSuspend,
  postUnsuspend,
} from './admin.controller';

/**
 * The admin portal. Every route checks its own permission here; the app hides what the
 * signed-in account can't use, but decides nothing.
 */
export const adminRouter: Router = Router();

adminRouter.use('/admin', (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

adminRouter.get('/admin/billing', authMiddleware, requirePermission('billing.manage'), getBilling);
adminRouter.post(
  '/admin/billing',
  authMiddleware,
  requirePermission('billing.manage'),
  rateLimit({ windowMs: 60000, max: 12, keyGenerator: (req) => String(req.user!.userid) }),
  changeBilling
);

adminRouter.get('/admin/me', authMiddleware, getAdminMe);
adminRouter.get(
  '/admin/live',
  authMiddleware,
  requirePermission('dashboard.view'),
  requirePermission('users.view'),
  getLiveStats
);
adminRouter.get(
  '/admin/dashboard',
  authMiddleware,
  requirePermission('dashboard.view'),
  getDashboardStats
);

adminRouter.get('/admin/users', authMiddleware, requirePermission('users.view'), getUsers);
adminRouter.get('/admin/users/:id', authMiddleware, requirePermission('users.view'), getUser);
adminRouter.get(
  '/admin/users/:id/activity',
  authMiddleware,
  requirePermission('activity.view'),
  getActivity
);

adminRouter.post(
  '/admin/users/:id/suspend',
  authMiddleware,
  requirePermission('users.suspend'),
  postSuspend
);
adminRouter.post(
  '/admin/users/:id/unsuspend',
  authMiddleware,
  requirePermission('users.suspend'),
  postUnsuspend
);
adminRouter.delete(
  '/admin/users/:id/sessions',
  authMiddleware,
  requirePermission('users.revoke_sessions'),
  deleteSessions
);
adminRouter.delete(
  '/admin/users/:id/sessions/:sessionId',
  authMiddleware,
  requirePermission('users.revoke_sessions'),
  deleteSession
);
adminRouter.post(
  '/admin/users/:id/reset-profile',
  authMiddleware,
  requirePermission('users.edit'),
  postResetProfile
);
adminRouter.delete(
  '/admin/users/:id',
  authMiddleware,
  requirePermission('users.delete'),
  deleteUser
);

adminRouter.get('/admin/releases', authMiddleware, requirePermission('app.releases'), getReleases);
adminRouter.delete(
  '/admin/releases',
  authMiddleware,
  requirePermission('app.releases'),
  deleteReleases
);

adminRouter.get('/admin/audit', authMiddleware, requirePermission('audit.view'), getAuditLog);
adminRouter.get('/admin/crashes', authMiddleware, requirePermission('app.crashes'), getCrashes);
adminRouter.get(
  '/admin/crashes/:id',
  authMiddleware,
  requirePermission('app.crashes'),
  getCrashDetail
);

adminRouter.post(
  '/app/feedback',
  authMiddleware,
  rateLimit({
    windowMs: 600000,
    limit: 5,
    keyGenerator: (req) => String(req.user!.userid),
    message: { message: 'Please wait before sending more feedback.' },
  }),
  postFeedback
);
adminRouter.get(
  '/admin/feedback',
  authMiddleware,
  requirePermission('feedback.manage'),
  getFeedback
);
adminRouter.patch(
  '/admin/feedback/:id',
  authMiddleware,
  requirePermission('feedback.manage'),
  patchFeedback
);

adminRouter.get(
  '/admin/profile-themes',
  authMiddleware,
  requirePermission('themes.manage'),
  listThemes
);
adminRouter.put(
  '/admin/profile-themes',
  authMiddleware,
  requirePermission('themes.manage'),
  saveTheme
);
