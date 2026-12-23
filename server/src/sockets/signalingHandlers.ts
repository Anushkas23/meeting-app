import type { Server, Socket } from 'socket.io';
import {
  socketSignalAnswerSchema,
  socketSignalIceSchema,
  socketSignalOfferSchema,
} from '@meetly/shared';
import { presenceService } from '../services/presenceService.js';
import type { AuthenticatedSocketData } from '../types/index.js';

function resolveAuthorizedPeerSocketId(
  socket: Socket,
  roomId: string,
  callId: string,
): { fromId: string; peerSocketId: string } | null {
  const data = socket.data as AuthenticatedSocketData;
  if (!data.activeRoomId || !data.role || !data.participantId) {
    return null;
  }

  // Strictly reject cross-room or stale-socket signaling.
  if (data.activeRoomId !== roomId) {
    socket.emit('room:error', {
      code: 'CROSS_ROOM_SIGNAL',
      message: 'Signaling across different meeting rooms is not allowed.',
    });
    return null;
  }

  if (!presenceService.isCurrentSocket(roomId, data.role, socket.id)) {
    return null;
  }

  if (!presenceService.isActiveCall(roomId, callId)) {
    return null;
  }

  const peer = presenceService.getPeerSlot(roomId, data.role);
  if (!peer?.socketId) {
    return null;
  }

  return { fromId: data.participantId, peerSocketId: peer.socketId };
}

export function registerSignalingHandlers(io: Server, socket: Socket): void {
  socket.on('signal:offer', (rawPayload: unknown) => {
    const parsed = socketSignalOfferSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return;
    }

    const { roomId, callId, sdp } = parsed.data;
    const data = socket.data as AuthenticatedSocketData;
    // Host is the designated offer creator to prevent glare/collisions.
    if (data.role !== 'host') {
      return;
    }

    const target = resolveAuthorizedPeerSocketId(socket, roomId, callId);
    if (!target) {
      return;
    }

    io.to(target.peerSocketId).emit('signal:offer', {
      callId,
      fromId: target.fromId,
      sdp,
    });
  });

  socket.on('signal:answer', (rawPayload: unknown) => {
    const parsed = socketSignalAnswerSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return;
    }

    const { roomId, callId, sdp } = parsed.data;
    const data = socket.data as AuthenticatedSocketData;
    if (data.role !== 'guest') {
      return;
    }

    const target = resolveAuthorizedPeerSocketId(socket, roomId, callId);
    if (!target) {
      return;
    }

    io.to(target.peerSocketId).emit('signal:answer', {
      callId,
      fromId: target.fromId,
      sdp,
    });
  });

  socket.on('signal:ice', (rawPayload: unknown) => {
    const parsed = socketSignalIceSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return;
    }

    const { roomId, callId, candidate } = parsed.data;
    const target = resolveAuthorizedPeerSocketId(socket, roomId, callId);
    if (!target) {
      return;
    }

    io.to(target.peerSocketId).emit('signal:ice', {
      callId,
      fromId: target.fromId,
      candidate,
    });
  });
}
