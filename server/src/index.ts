import http from 'node:http';
import type { Server as SocketIOServer } from 'socket.io';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { getEnv } from './config/environment.js';
import { presenceService } from './services/presenceService.js';
import { attachSocketServer } from './sockets/index.js';

async function bootstrap(): Promise<void> {
  const env = getEnv();

  await connectDatabase(env.MONGODB_URI);
  console.log('[DB] Connected to MongoDB.');

  let io: SocketIOServer | null = null;
  const app = createApp(() => io);
  const httpServer = http.createServer(app);
  io = attachSocketServer(httpServer);

  const host = '0.0.0.0';
  httpServer.listen(env.PORT, host, () => {
    console.log(`[Server] Meetly listening on http://${host}:${env.PORT} (${env.NODE_ENV})`);
    if (env.TURN_PROVIDER === 'cloudflare') {
      console.log('[ICE] Managed TURN provider configured: cloudflare');
    } else {
      console.log('[ICE] No TURN provider configured; using STUN only.');
    }
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[Server] Received ${signal}, shutting down gracefully...`);
    presenceService.clearAll();
    io?.close();
    httpServer.close(() => {
      void disconnectDatabase().finally(() => {
        process.exit(0);
      });
    });

    setTimeout(() => {
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((error) => {
  console.error('[Startup] Failed to start Meetly server:', error instanceof Error ? error.message : error);
  process.exit(1);
});
