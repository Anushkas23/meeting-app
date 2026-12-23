import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { Server as SocketIOServer } from 'socket.io';
import { createApp } from '../../server/src/app.js';
import { connectDatabase, disconnectDatabase } from '../../server/src/config/database.js';
import { loadEnv, setEnvForTesting } from '../../server/src/config/environment.js';
import { presenceService } from '../../server/src/services/presenceService.js';
import { attachSocketServer } from '../../server/src/sockets/index.js';

export interface TestServerContext {
  mongo: MongoMemoryServer;
  httpServer: http.Server;
  io: SocketIOServer;
  baseUrl: string;
  close: () => Promise<void>;
}

export async function startTestServer(envOverrides?: Record<string, string>): Promise<TestServerContext> {
  const mongo = await MongoMemoryServer.create();
  const mongoUri = mongo.getUri();

  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: '5000',
    PUBLIC_ORIGIN: 'http://127.0.0.1:5173',
    MONGODB_URI: mongoUri,
    DISCONNECT_GRACE_MS: '1500',
    MEETING_EXPIRY_HOURS: '24',
    TURN_PROVIDER: '',
    ...envOverrides,
  });
  setEnvForTesting(env);

  await connectDatabase(mongoUri);

  let io: SocketIOServer | null = null;
  const app = createApp(() => io);
  const httpServer = http.createServer(app);
  io = attachSocketServer(httpServer);

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });

  const { port } = httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    mongo,
    httpServer,
    io,
    baseUrl,
    close: async () => {
      presenceService.clearAll();
      io?.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      await disconnectDatabase();
      await mongo.stop();
    },
  };
}

export function extractMeetlyCookie(setCookieHeader: string[] | string | undefined): string {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const raw = list.find((item) => item.startsWith('meetly_session='));
  if (!raw) {
    throw new Error('Expected meetly_session cookie in response headers.');
  }
  return raw.split(';')[0] ?? raw;
}
