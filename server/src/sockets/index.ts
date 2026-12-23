import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { getEnv } from '../config/environment.js';
import type { AuthenticatedSocketData } from '../types/index.js';
import { extractSessionToken } from '../utils/cookies.js';
import { hashSessionToken } from '../utils/crypto.js';
import { getAllowedOrigins, isAllowedOrigin } from '../utils/origin.js';
import { registerChatHandlers } from './chatHandlers.js';
import { registerRoomHandlers } from './roomHandlers.js';
import { registerSignalingHandlers } from './signalingHandlers.js';

export function attachSocketServer(httpServer: HttpServer): SocketIOServer {
  const env = getEnv();
  const allowedOrigins = getAllowedOrigins(env.PUBLIC_ORIGIN, env.NODE_ENV);

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin, allowedOrigins, env.NODE_ENV)) {
          callback(null, true);
        } else {
          callback(new Error('Origin not allowed'));
        }
      },
      credentials: true,
    },
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      if (isAllowedOrigin(origin, allowedOrigins, env.NODE_ENV)) {
        callback(null, true);
      } else {
        callback('Origin not allowed', false);
      }
    },
    maxHttpBufferSize: 256 * 1024, // 256 KB ceiling for signaling/chat payloads
    pingInterval: 20_000,
    pingTimeout: 20_000,
  });

  // Authenticate every WebSocket handshake using the anonymous HttpOnly session cookie.
  io.use((socket, next) => {
    const token = extractSessionToken(socket.handshake.headers.cookie);
    if (!token) {
      next(new Error('UNAUTHORIZED'));
      return;
    }

    const data = socket.data as AuthenticatedSocketData;
    data.sessionHash = hashSessionToken(token);
    data.activeRoomId = null;
    data.participantId = null;
    data.role = null;
    data.displayName = null;
    next();
  });

  io.on('connection', (socket) => {
    registerRoomHandlers(io, socket);
    registerSignalingHandlers(io, socket);
    registerChatHandlers(io, socket);
  });

  return io;
}
