import rateLimit from 'express-rate-limit';
import { getEnv } from '../config/environment.js';

function createLimiter(max: number, windowMs: number, message: string) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => getEnv().NODE_ENV === 'test',
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message,
        },
      });
    },
  });
}

export const createMeetingLimiter = createLimiter(
  20,
  15 * 60 * 1000,
  'Too many meetings created. Please wait a few minutes and try again.',
);

export const joinMeetingLimiter = createLimiter(
  60,
  15 * 60 * 1000,
  'Too many join attempts. Please wait a moment and try again.',
);

export const iceServersLimiter = createLimiter(
  60,
  5 * 60 * 1000,
  'Too many connection credential requests. Please wait a moment.',
);

export const apiGeneralLimiter = createLimiter(
  300,
  5 * 60 * 1000,
  'Too many requests. Please slow down and try again.',
);
