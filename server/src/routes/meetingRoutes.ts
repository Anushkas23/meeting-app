import { Router } from 'express';
import type { Server as SocketIOServer } from 'socket.io';
import { createMeetingController } from '../controllers/meetingController.js';
import {
  apiGeneralLimiter,
  createMeetingLimiter,
  iceServersLimiter,
  joinMeetingLimiter,
} from '../middleware/rateLimiter.js';
import { ensureSession, readSession } from '../middleware/session.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export function createMeetingRouter(getIO: () => SocketIOServer | null): Router {
  const router = Router();
  const controller = createMeetingController(getIO);

  router.use(apiGeneralLimiter);

  router.post('/meetings', createMeetingLimiter, ensureSession, asyncHandler(controller.create));
  router.get('/meetings/:roomId', readSession, asyncHandler(controller.getInfo));
  router.post('/meetings/:roomId/join', joinMeetingLimiter, ensureSession, asyncHandler(controller.join));
  router.get('/meetings/:roomId/participants', readSession, asyncHandler(controller.participants));
  router.get('/meetings/:roomId/messages', readSession, asyncHandler(controller.messages));
  router.get(
    '/meetings/:roomId/ice-servers',
    iceServersLimiter,
    readSession,
    asyncHandler(controller.iceServers),
  );
  router.post('/meetings/:roomId/end', readSession, asyncHandler(controller.end));

  return router;
}
