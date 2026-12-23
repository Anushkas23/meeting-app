import { Router } from 'express';
import { isDatabaseReady } from '../config/database.js';

export function createHealthRouter(): Router {
  const router = Router();

  router.get('/healthz', (_req, res) => {
    const dbReady = isDatabaseReady();
    if (!dbReady) {
      res.status(503).json({
        success: false,
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Database connection is unavailable.',
        },
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        status: 'ok',
        database: 'connected',
        uptimeSeconds: Math.round(process.uptime()),
      },
    });
  });

  return router;
}
