import { assistantRouter } from '@/features/assistant/assistant.routes';
import { Router } from 'express';
import { userRouter } from '@/features/auth/user.routes';
import { postRouter } from '@/features/post/post.routes';
import { chatRouter } from '@/features/chat/chat.routes';
import { storyRouter } from '@/features/story/story.routes';
import { musicRouter } from '@/features/music/music.routes';
import { uploadRouter } from '@/features/upload/upload.routes';
import { paymentRouter, paymentWebhookRouter } from '@/features/payment/payment.routes';
import { appUpdateRouter, appUpdateWebhookRouter } from '@/features/app-update/app-update.routes';
import { gifRouter } from '@/features/gif/gif.routes';
import { roomsRouter } from '@/features/rooms/rooms.routes';
import { diagnosticsRouter } from '@/features/diagnostics/diagnostics.routes';
import { adminRouter } from '@/features/admin/admin.routes';

export const webhookRouter: Router = Router();
webhookRouter.use(paymentWebhookRouter);
webhookRouter.use(appUpdateWebhookRouter);

export const apiRouters: Router[] = [
  userRouter,
  postRouter,
  chatRouter,
  storyRouter,
  musicRouter,
  uploadRouter,
  paymentRouter,
  appUpdateRouter,
  gifRouter,
  roomsRouter,
  diagnosticsRouter,
  adminRouter,
  assistantRouter,
];
