import type { Server, Socket } from 'socket.io';
import {
  socketCallRetrySchema,
  socketMediaStateSchema,
  socketRoomJoinSchema,
  socketRoomLeaveSchema,
  type CallReadyPayload,
  type RoomJoinAckData,
  type SocketAck,
} from '@meetly/shared';
import { getEnv } from '../config/environment.js';
import { getSocketRoomName } from '../controllers/meetingController.js';
import {
  getAuthorizedMeeting,
  touchParticipantJoined,
  touchParticipantLeft,
} from '../services/meetingService.js';
import { presenceService, type LiveRoomState } from '../services/presenceService.js';
import type { AuthenticatedSocketData } from '../types/index.js';
import { AppError } from '../utils/errors.js';

function emitCallReady(io: Server, room: LiveRoomState, callId: string): void {
  if (!room.host?.socketId || !room.guest?.socketId) {
    return;
  }

  const hostPayload: CallReadyPayload = {
    callId,
    role: 'host',
    peer: presenceService.toPublicParticipant(room.guest),
  };

  const guestPayload: CallReadyPayload = {
    callId,
    role: 'guest',
    peer: presenceService.toPublicParticipant(room.host),
  };

  io.to(room.host.socketId).emit('call:ready', hostPayload);
  io.to(room.guest.socketId).emit('call:ready', guestPayload);
}

function formatSocketError(error: unknown): { code: string; message: string } {
  if (error instanceof AppError) {
    return { code: error.code, message: error.message };
  }
  return { code: 'INTERNAL_ERROR', message: 'Unable to complete the request.' };
}

export function registerRoomHandlers(io: Server, socket: Socket): void {
  const data = socket.data as AuthenticatedSocketData;

  socket.on('room:join', async (rawPayload: unknown, ack?: (res: SocketAck<RoomJoinAckData>) => void) => {
    const parsed = socketRoomJoinSchema.safeParse(rawPayload);
    if (!parsed.success) {
      const error = {
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid room join payload.',
      };
      ack?.({ ok: false, error });
      socket.emit('room:error', error);
      return;
    }

    const { roomId, micEnabled, cameraEnabled, preserveCall } = parsed.data;

    try {
      const membership = await getAuthorizedMeeting(roomId, data.sessionHash);
      const socketRoom = getSocketRoomName(roomId);

      // If this socket was previously bound to a different room, leave it cleanly.
      if (data.activeRoomId && data.activeRoomId !== roomId && data.role) {
        const previousRoomId = data.activeRoomId;
        const previousRole = data.role;
        const removed = presenceService.removeSocketImmediately(previousRoomId, previousRole, socket.id);
        await socket.leave(getSocketRoomName(previousRoomId));
        if (removed && data.participantId) {
          io.to(getSocketRoomName(previousRoomId)).emit('peer:left', {
            participantId: data.participantId,
            reason: 'left',
          });
        }
      }

      const { room, slot, replacedSocketId, wasReconnecting } = presenceService.attachSocket({
        roomId,
        role: membership.role,
        participantId: membership.participant.id,
        displayName: membership.participant.displayName,
        socketId: socket.id,
        micEnabled,
        cameraEnabled,
      });

      data.activeRoomId = roomId;
      data.role = membership.role;
      data.participantId = membership.participant.id;
      data.displayName = membership.participant.displayName;

      if (replacedSocketId) {
        const oldSocket = io.sockets.sockets.get(replacedSocketId);
        if (oldSocket) {
          const oldData = oldSocket.data as AuthenticatedSocketData;
          oldData.activeRoomId = null;
          oldData.role = null;
          oldData.participantId = null;
          oldData.displayName = null;
          oldSocket.emit('room:error', {
            code: 'SESSION_REPLACED',
            message: 'This meeting was opened in another tab or refreshed.',
          });
          await oldSocket.leave(socketRoom);
          oldSocket.disconnect(true);
        }
      }

      // Guard against a concurrent join replacing this socket during the await above.
      if (!presenceService.isCurrentSocket(roomId, membership.role, socket.id)) {
        return;
      }

      await socket.join(socketRoom);

      // Re-verify after joining the Socket.IO room in case another tab took over.
      if (!presenceService.isCurrentSocket(roomId, membership.role, socket.id)) {
        await socket.leave(socketRoom);
        return;
      }

      void touchParticipantJoined(roomId, membership.role).catch((err: unknown) => {
        console.warn('[DB] Failed to update lastJoinedAt:', err instanceof Error ? err.message : 'unknown');
      });

      const peerSlot = presenceService.getPeerSlot(roomId, membership.role);
      const peerConnected = Boolean(peerSlot?.socketId);

      let callId = room.activeCallId;
      const shouldStartNewCall = peerConnected && (!preserveCall || !room.activeCallId);
      if (shouldStartNewCall) {
        callId = presenceService.startNewCall(roomId);
      }

      // Notify peer of our arrival / updated state.
      if (peerSlot?.socketId) {
        io.to(peerSlot.socketId).emit('peer:joined', {
          participant: presenceService.toPublicParticipant(slot),
        });
      }

      ack?.({
        ok: true,
        data: {
          participantId: membership.participant.id,
          role: membership.role,
          displayName: membership.participant.displayName,
          peer: peerSlot && peerSlot.socketId ? presenceService.toPublicParticipant(peerSlot) : null,
          callId,
        },
      });

      if (shouldStartNewCall && callId) {
        emitCallReady(io, room, callId);
      } else if (wasReconnecting && peerSlot?.socketId) {
        io.to(peerSlot.socketId).emit('media:state', {
          participantId: slot.participantId,
          micEnabled: slot.micEnabled,
          cameraEnabled: slot.cameraEnabled,
        });
      }
    } catch (error) {
      const formatted = formatSocketError(error);
      ack?.({ ok: false, error: formatted });
      socket.emit('room:error', formatted);
    }
  });

  socket.on('room:leave', async (rawPayload: unknown, ack?: (res: SocketAck<{ left: true }>) => void) => {
    const parsed = socketRoomLeaveSchema.safeParse(rawPayload);
    if (!parsed.success || !data.activeRoomId || !data.role || !data.participantId) {
      ack?.({ ok: true, data: { left: true } });
      return;
    }

    const { roomId } = parsed.data;
    if (roomId !== data.activeRoomId) {
      ack?.({ ok: false, error: { code: 'ROOM_MISMATCH', message: 'Not in this meeting room.' } });
      return;
    }

    const role = data.role;
    const participantId = data.participantId;
    const removed = presenceService.removeSocketImmediately(roomId, role, socket.id);

    await socket.leave(getSocketRoomName(roomId));
    data.activeRoomId = null;
    data.role = null;
    data.participantId = null;
    data.displayName = null;

    if (removed) {
      void touchParticipantLeft(roomId, role).catch((err: unknown) => {
        console.warn('[DB] Failed to update lastLeftAt:', err instanceof Error ? err.message : 'unknown');
      });
      socket.to(getSocketRoomName(roomId)).emit('peer:left', {
        participantId,
        reason: 'left',
      });
    }

    ack?.({ ok: true, data: { left: true } });
  });

  socket.on('media:state', (rawPayload: unknown) => {
    const parsed = socketMediaStateSchema.safeParse(rawPayload);
    if (!parsed.success || !data.activeRoomId || !data.role || !data.participantId) {
      return;
    }

    const { roomId, micEnabled, cameraEnabled } = parsed.data;
    if (roomId !== data.activeRoomId) {
      return;
    }

    const updated = presenceService.updateMediaState(roomId, data.role, socket.id, micEnabled, cameraEnabled);
    if (!updated) {
      return;
    }

    const peer = presenceService.getPeerSlot(roomId, data.role);
    if (peer?.socketId) {
      io.to(peer.socketId).emit('media:state', {
        participantId: updated.participantId,
        micEnabled: updated.micEnabled,
        cameraEnabled: updated.cameraEnabled,
      });
    }
  });

  socket.on('call:retry', async (rawPayload: unknown, ack?: (res: SocketAck<{ callId: string | null; throttled?: boolean }>) => void) => {
    const parsed = socketCallRetrySchema.safeParse(rawPayload);
    if (!parsed.success) {
      ack?.({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid retry request.' } });
      return;
    }

    const { roomId } = parsed.data;
    if (!data.activeRoomId || data.activeRoomId !== roomId || !data.role) {
      ack?.({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized for this meeting.' } });
      return;
    }

    try {
      await getAuthorizedMeeting(roomId, data.sessionHash);
      if (!presenceService.isCurrentSocket(roomId, data.role, socket.id)) {
        ack?.({ ok: false, error: { code: 'STALE_SOCKET', message: 'Connection has been replaced.' } });
        return;
      }

      if (!presenceService.canRetryCall(roomId)) {
        const currentCallId = presenceService.getRoom(roomId)?.activeCallId ?? null;
        ack?.({ ok: true, data: { callId: currentCallId, throttled: true } });
        return;
      }

      const callId = presenceService.startNewCall(roomId);
      const room = presenceService.getRoom(roomId);
      if (room && callId) {
        emitCallReady(io, room, callId);
      }
      ack?.({ ok: true, data: { callId, throttled: false } });
    } catch (error) {
      ack?.({ ok: false, error: formatSocketError(error) });
    }
  });

  socket.on('disconnect', () => {
    const roomId = data.activeRoomId;
    const role = data.role;
    const participantId = data.participantId;
    if (!roomId || !role || !participantId) {
      return;
    }

    const graceMs = getEnv().DISCONNECT_GRACE_MS;
    const scheduled = presenceService.scheduleDisconnect(roomId, role, socket.id, graceMs, () => {
      void touchParticipantLeft(roomId, role).catch((err: unknown) => {
        console.warn('[DB] Failed to update lastLeftAt on timeout:', err instanceof Error ? err.message : 'unknown');
      });
      io.to(getSocketRoomName(roomId)).emit('peer:left', {
        participantId,
        reason: 'timeout',
      });
    });

    if (scheduled) {
      io.to(getSocketRoomName(roomId)).emit('peer:reconnecting', {
        participantId,
        graceMs,
      });
    }
  });
}
