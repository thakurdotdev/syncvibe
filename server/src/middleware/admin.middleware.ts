import type { Request, Response, NextFunction } from 'express';
import { hasPermission, type Permission } from '@/features/admin/admin.permissions';

/** After `authMiddleware`. Refuses the request unless the signed-in account holds `permission`. */
export const requirePermission =
  (permission: Permission) =>
  (req: Request, res: Response, next: NextFunction): void => {
    if (!hasPermission(req.user, permission)) {
      res.status(403).json({ success: false, message: 'Forbidden' });
      return;
    }
    next();
  };
