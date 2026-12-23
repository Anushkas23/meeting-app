import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Server as SocketIOServer } from 'socket.io';
import { getEnv } from './config/environment.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createHealthRouter } from './routes/healthRoutes.js';
import { createMeetingRouter } from './routes/meetingRoutes.js';
import { getAllowedOrigins, isAllowedOrigin } from './utils/origin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(getIO: () => SocketIOServer | null = () => null): Express {
  const env = getEnv();
  const app = express();
  const allowedOrigins = getAllowedOrigins(env.PUBLIC_ORIGIN, env.NODE_ENV);

  if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          mediaSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'", 'ws:', 'wss:', env.PUBLIC_ORIGIN],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );

  // Origin check for browser state-changing API requests (CSRF defense-in-depth alongside SameSite=Lax).
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }

    const origin = req.headers.origin;
    if (origin && !isAllowedOrigin(origin, allowedOrigins, env.NODE_ENV)) {
      res.status(403).json({
        success: false,
        error: {
          code: 'INVALID_ORIGIN',
          message: 'Request origin is not permitted.',
        },
      });
      return;
    }
    next();
  });

  app.use(express.json({ limit: '32kb' }));

  app.use(createHealthRouter());
  app.use('/api', createMeetingRouter(getIO));

  // Explicit JSON 404 for unknown API paths (never fall through to index.html).
  app.use('/api', (_req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'API endpoint not found.',
      },
    });
  });

  // Serve built React frontend in production (single Render web service).
  const clientDistPath = path.resolve(__dirname, '../../client/dist');
  const indexHtmlPath = path.join(clientDistPath, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(clientDistPath, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/socket.io') || req.path === '/healthz') {
        next();
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  app.use(errorHandler);

  return app;
}
