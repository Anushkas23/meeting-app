import type { Server, Socket } from 'socket.io';
import { socketChatSendSchema, type ChatMessage, type SocketAck } from '@meetly/shared';
import { getSocketRoomName } from '../controllers/meetingController.js';
import { getAuthorizedMeeting, saveMessage } from '../services/meetingService.js';
import type { AuthenticatedSocketData } from '../types/index.js';
import { AppError } from '../utils/errors.js';

const CHAT_RATE_LIMIT_MAX = 30;
const CHAT_RATE_LIMIT_WINDOW_MS = 10_000;

export function registerChatHandlers(io: Server, socket: Socket): void {
  const data = socket.data as AuthenticatedSocketData;
  const sentTimestamps: number[] = [];

  socket.on('chat:send', async (rawPayload: unknown, ack?: (res: SocketAck<ChatMessage>) => void) => {
    const parsed = socketChatSendSchema.safeParse(rawPayload);
    if (!parsed.success) {
      ack?.({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid message payload.',
        },
      });
      return;
    }

    const { roomId, clientMessageId, text } = parsed.data;
    if (!data.activeRoomId || data.activeRoomId !== roomId || !data.participantId) {
      ack?.({
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Join the meeting before sending messages.',
        },
      });
      return;
    }

    const now = Date.now();
    while (sentTimestamps.length > 0 && now - (sentTimestamps[0] ?? 0) > CHAT_RATE_LIMIT_WINDOW_MS) {
      sentTimestamps.shift();
    }
    if (sentTimestamps.length >= CHAT_RATE_LIMIT_MAX) {
      ack?.({
        ok: false,
        error: {
          code: 'RATE_LIMITED',
          message: 'You are sending messages too quickly. Please wait a moment.',
        },
      });
      return;
    }
    sentTimestamps.push(now);

    try {
      const membership = await getAuthorizedMeeting(roomId, data.sessionHash);
      const { message, created } = await saveMessage({
        roomId,
        senderId: membership.participant.id,
        clientMessageId,
        text,
      });

      if (created) {
        io.to(getSocketRoomName(roomId)).emit('chat:message', message);
      }

      ack?.({ ok: true, data: message });
    } catch (error) {
      if (error instanceof AppError) {
        ack?.({ ok: false, error: { code: error.code, message: error.message } });
        return;
      }
      ack?.({
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'Could not send message. Please try again.' },
      });
    }
  });
}
