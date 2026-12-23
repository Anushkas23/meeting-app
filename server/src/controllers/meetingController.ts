import type { Request, Response } from 'express';
import type { Server as SocketIOServer } from 'socket.io';
import {
  createMeetingSchema,
  joinMeetingSchema,
  messagesQuerySchema,
  roomIdSchema,
} from '@meetly/shared';
import { getEnv } from '../config/environment.js';
import { getIceServers } from '../services/iceServerService.js';
import {
  createMeeting,
  endMeeting,
  getAuthorizedMeeting,
  getMeetingInfo,
  getMessages,
  getParticipants,
  joinMeeting,
} from '../services/meetingService.js';
import { AppError } from '../utils/errors.js';

export function getSocketRoomName(roomId: string): string {
  return `room:${roomId}`;
}

function requireSessionHash(req: Request): string {
  if (!req.sessionHash) {
    throw new AppError(403, 'FORBIDDEN', 'You are not authorized to access this meeting.');
  }
  return req.sessionHash;
}

export function createMeetingController(getIO: () => SocketIOServer | null) {
  return {
    create: async (req: Request, res: Response): Promise<void> => {
      const env = getEnv();
      const body = createMeetingSchema.parse(req.body);
      const sessionHash = requireSessionHash(req);

      const data = await createMeeting({
        displayName: body.displayName,
        sessionHash,
        publicOrigin: env.PUBLIC_ORIGIN,
        expiryHours: env.MEETING_EXPIRY_HOURS,
      });

      res.status(201).json({ success: true, data });
    },

    getInfo: async (req: Request, res: Response): Promise<void> => {
      const roomId = roomIdSchema.parse(req.params.roomId);
      const data = await getMeetingInfo(roomId, req.sessionHash);
      res.status(200).json({ success: true, data });
    },

    join: async (req: Request, res: Response): Promise<void> => {
      const roomId = roomIdSchema.parse(req.params.roomId);
      const body = joinMeetingSchema.parse(req.body);
      const sessionHash = requireSessionHash(req);

      const data = await joinMeeting({
        roomId,
        displayName: body.displayName,
        sessionHash,
      });

      res.status(200).json({ success: true, data });
    },

    participants: async (req: Request, res: Response): Promise<void> => {
      const roomId = roomIdSchema.parse(req.params.roomId);
      const participants = await getParticipants(roomId, req.sessionHash);
      res.status(200).json({ success: true, data: { participants } });
    },

    messages: async (req: Request, res: Response): Promise<void> => {
      const roomId = roomIdSchema.parse(req.params.roomId);
      const query = messagesQuerySchema.parse(req.query);
      const data = await getMessages({
        roomId,
        sessionHash: req.sessionHash,
        limit: query.limit,
        before: query.before,
      });
      res.status(200).json({ success: true, data });
    },

    iceServers: async (req: Request, res: Response): Promise<void> => {
      const roomId = roomIdSchema.parse(req.params.roomId);
      await getAuthorizedMeeting(roomId, req.sessionHash);
      const data = await getIceServers();
      res.setHeader('Cache-Control', 'no-store, private');
      res.status(200).json({ success: true, data });
    },

    end: async (req: Request, res: Response): Promise<void> => {
      const roomId = roomIdSchema.parse(req.params.roomId);
      const { response: data, alreadyEnded } = await endMeeting(roomId, req.sessionHash);

      if (!alreadyEnded) {
        const io = getIO();
        if (io) {
          const socketRoom = getSocketRoomName(roomId);
          io.to(socketRoom).emit('room:ended', {
            roomId: data.roomId,
            endedAt: data.endedAt,
            reason: 'host_ended',
          });
          io.in(socketRoom).socketsLeave(socketRoom);
        }
      }

      res.status(200).json({ success: true, data });
    },
  };
}
