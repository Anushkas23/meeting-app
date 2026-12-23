import { z } from 'zod';

export const DISPLAY_NAME_MAX_LENGTH = 50;
export const MESSAGE_TEXT_MAX_LENGTH = 2000;
export const DEFAULT_MESSAGES_LIMIT = 50;
export const MAX_MESSAGES_LIMIT = 100;
export const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
export const CALL_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
export const CLIENT_MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

const normalizeDisplayName = (value: string) => value.trim().replace(/\s+/g, ' ');

export const displayNameSchema = z
  .string({ error: 'Display name is required.' })
  .transform(normalizeDisplayName)
  .pipe(
    z
      .string()
      .min(1, 'Please enter a display name.')
      .max(DISPLAY_NAME_MAX_LENGTH, `Display name must be ${DISPLAY_NAME_MAX_LENGTH} characters or fewer.`),
  );

export const roomIdSchema = z
  .string()
  .trim()
  .regex(ROOM_ID_PATTERN, 'This meeting link is invalid.');

export const createMeetingSchema = z.object({
  displayName: displayNameSchema,
});

export const joinMeetingSchema = z.object({
  displayName: displayNameSchema,
});

export const messagesQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_MESSAGES_LIMIT)
    .default(DEFAULT_MESSAGES_LIMIT),
  before: z
    .string()
    .trim()
    .regex(/^\d+_[0-9a-fA-F]{24}$/, 'Invalid pagination cursor.')
    .optional(),
});

export const socketRoomJoinSchema = z.object({
  roomId: roomIdSchema,
  micEnabled: z.boolean(),
  cameraEnabled: z.boolean(),
  preserveCall: z.boolean().optional(),
});

export const socketRoomLeaveSchema = z.object({
  roomId: roomIdSchema,
});

const sdpSchema = z.object({
  type: z.enum(['offer', 'answer']),
  sdp: z.string().min(1).max(120_000),
});

export const socketSignalOfferSchema = z.object({
  roomId: roomIdSchema,
  callId: z.string().regex(CALL_ID_PATTERN),
  sdp: sdpSchema.refine((val) => val.type === 'offer', {
    message: 'Expected an SDP offer.',
  }),
});

export const socketSignalAnswerSchema = z.object({
  roomId: roomIdSchema,
  callId: z.string().regex(CALL_ID_PATTERN),
  sdp: sdpSchema.refine((val) => val.type === 'answer', {
    message: 'Expected an SDP answer.',
  }),
});

export const socketSignalIceSchema = z.object({
  roomId: roomIdSchema,
  callId: z.string().regex(CALL_ID_PATTERN),
  candidate: z.object({
    candidate: z.string().max(4096),
    sdpMid: z.string().max(64).nullable().optional(),
    sdpMLineIndex: z.number().int().min(0).max(128).nullable().optional(),
    usernameFragment: z.string().max(256).nullable().optional(),
  }),
});

export const socketMediaStateSchema = z.object({
  roomId: roomIdSchema,
  micEnabled: z.boolean(),
  cameraEnabled: z.boolean(),
});

export const socketChatSendSchema = z.object({
  roomId: roomIdSchema,
  clientMessageId: z.string().regex(CLIENT_MESSAGE_ID_PATTERN, 'Invalid message identifier.'),
  text: z
    .string({ error: 'Message text is required.' })
    .transform((v) => v.trim())
    .pipe(
      z
        .string()
        .min(1, 'Message cannot be empty.')
        .max(MESSAGE_TEXT_MAX_LENGTH, `Message must be ${MESSAGE_TEXT_MAX_LENGTH} characters or fewer.`),
    ),
});

export const socketCallRetrySchema = z.object({
  roomId: roomIdSchema,
  reason: z.string().max(120).optional(),
});
