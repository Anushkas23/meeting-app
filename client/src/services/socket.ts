import { io, type Socket } from 'socket.io-client';

export function createMeetlySocket(): Socket {
  return io({
    autoConnect: false,
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
    timeout: 10_000,
  });
}
