import mongoose from 'mongoose';
import type {
  ChatMessage,
  CreateMeetingResponse,
  EndMeetingResponse,
  JoinMeetingResponse,
  MeetingInfoResponse,
  MessagesResponse,
  ParticipantRole,
  PublicParticipant,
} from '@meetly/shared';
import { MeetingModel, type MeetingDocument, type ParticipantRecord } from '../models/Meeting.js';
import { MessageModel, type MessageDocument } from '../models/Message.js';
import { AppError } from '../utils/errors.js';
import { generateParticipantId, generateRoomId } from '../utils/crypto.js';
import { presenceService } from './presenceService.js';

export interface AuthorizedMembership {
  meeting: MeetingDocument;
  role: ParticipantRole;
  participant: ParticipantRecord;
}

function isExpired(meeting: MeetingDocument, now = new Date()): boolean {
  return meeting.expiresAt.getTime() <= now.getTime();
}

function assertMeetingOpen(meeting: MeetingDocument | null): MeetingDocument {
  if (!meeting) {
    throw new AppError(404, 'MEETING_NOT_FOUND', 'This meeting link is invalid.');
  }
  if (meeting.status === 'ended') {
    throw new AppError(410, 'MEETING_ENDED', 'The meeting has ended.');
  }
  if (isExpired(meeting)) {
    throw new AppError(410, 'MEETING_EXPIRED', 'This meeting has expired.');
  }
  return meeting;
}

function resolveMembership(
  meeting: MeetingDocument,
  sessionHash: string | undefined,
): { role: ParticipantRole; participant: ParticipantRecord } | null {
  if (!sessionHash) {
    return null;
  }
  if (meeting.host.sessionHash === sessionHash) {
    return { role: 'host', participant: meeting.host };
  }
  if (meeting.guest && meeting.guest.sessionHash === sessionHash) {
    return { role: 'guest', participant: meeting.guest };
  }
  return null;
}

function serializeMessage(doc: MessageDocument): ChatMessage {
  return {
    id: doc._id.toString(),
    roomId: doc.roomId,
    senderId: doc.senderId,
    clientMessageId: doc.clientMessageId,
    text: doc.text,
    createdAt: doc.createdAt.toISOString(),
  };
}

function buildCursor(doc: MessageDocument): string {
  return `${doc.createdAt.getTime()}_${doc._id.toString()}`;
}

function parseCursor(cursor: string): { createdAt: Date; id: mongoose.Types.ObjectId } {
  const separator = cursor.indexOf('_');
  const timestampMs = Number(cursor.slice(0, separator));
  const idStr = cursor.slice(separator + 1);
  if (!Number.isFinite(timestampMs) || timestampMs <= 0 || !mongoose.isValidObjectId(idStr)) {
    throw new AppError(400, 'INVALID_CURSOR', 'Invalid pagination cursor.');
  }
  return {
    createdAt: new Date(timestampMs),
    id: new mongoose.Types.ObjectId(idStr),
  };
}

export async function createMeeting(params: {
  displayName: string;
  sessionHash: string;
  publicOrigin: string;
  expiryHours: number;
}): Promise<CreateMeetingResponse> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + params.expiryHours * 60 * 60 * 1000);
  const roomId = generateRoomId();
  const participantId = generateParticipantId();

  await MeetingModel.create({
    _id: roomId,
    status: 'open',
    host: {
      id: participantId,
      displayName: params.displayName,
      sessionHash: params.sessionHash,
      firstJoinedAt: now,
      lastJoinedAt: now,
      lastLeftAt: null,
    },
    guest: null,
    createdAt: now,
    expiresAt,
    endedAt: null,
  });

  return {
    roomId,
    inviteUrl: `${params.publicOrigin}/r/${roomId}`,
    role: 'host',
    participantId,
    displayName: params.displayName,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function getMeetingInfo(
  roomId: string,
  sessionHash: string | undefined,
): Promise<MeetingInfoResponse> {
  const doc = await MeetingModel.findById(roomId).lean<MeetingDocument | null>();
  const meeting = assertMeetingOpen(doc);
  const membership = resolveMembership(meeting, sessionHash);
  const isFull = meeting.guest !== null;

  return {
    roomId: meeting._id,
    status: meeting.status,
    isMember: membership !== null,
    role: membership?.role ?? null,
    participantId: membership?.participant.id ?? null,
    displayName: membership?.participant.displayName ?? null,
    isFull,
    canJoin: membership !== null || !isFull,
    expiresAt: meeting.expiresAt.toISOString(),
  };
}

export async function joinMeeting(params: {
  roomId: string;
  displayName: string;
  sessionHash: string;
}): Promise<JoinMeetingResponse> {
  const now = new Date();

  // Check whether this browser session already owns the host or guest slot.
  const existingDoc = await MeetingModel.findById(params.roomId).lean<MeetingDocument | null>();
  const existing = assertMeetingOpen(existingDoc);
  const membership = resolveMembership(existing, params.sessionHash);

  if (membership) {
    const prefix = membership.role;
    const updateResult = await MeetingModel.updateOne(
      { _id: params.roomId, status: 'open', expiresAt: { $gt: now } },
      {
        $set: {
          [`${prefix}.displayName`]: params.displayName,
          [`${prefix}.lastJoinedAt`]: now,
        },
      },
    );

    if (updateResult.matchedCount === 0) {
      const latest = await MeetingModel.findById(params.roomId).lean<MeetingDocument | null>();
      assertMeetingOpen(latest);
    }

    return {
      roomId: existing._id,
      participantId: membership.participant.id,
      displayName: params.displayName,
      role: membership.role,
      expiresAt: existing.expiresAt.toISOString(),
    };
  }

  // Atomically claim the guest seat so concurrent third-party joins cannot both succeed.
  const guestId = generateParticipantId();
  const claimed = await MeetingModel.findOneAndUpdate(
    {
      _id: params.roomId,
      status: 'open',
      expiresAt: { $gt: now },
      'host.sessionHash': { $ne: params.sessionHash },
      guest: null,
    },
    {
      $set: {
        guest: {
          id: guestId,
          displayName: params.displayName,
          sessionHash: params.sessionHash,
          firstJoinedAt: now,
          lastJoinedAt: now,
          lastLeftAt: null,
        },
      },
    },
    { returnDocument: 'after' },
  ).lean<MeetingDocument | null>();

  if (claimed && claimed.guest) {
    return {
      roomId: claimed._id,
      participantId: claimed.guest.id,
      displayName: claimed.guest.displayName,
      role: 'guest',
      expiresAt: claimed.expiresAt.toISOString(),
    };
  }

  // Re-read to report the exact failure reason accurately.
  const latest = await MeetingModel.findById(params.roomId).lean<MeetingDocument | null>();
  const openMeeting = assertMeetingOpen(latest);
  const retryMembership = resolveMembership(openMeeting, params.sessionHash);
  if (retryMembership) {
    return {
      roomId: openMeeting._id,
      participantId: retryMembership.participant.id,
      displayName: retryMembership.participant.displayName,
      role: retryMembership.role,
      expiresAt: openMeeting.expiresAt.toISOString(),
    };
  }

  throw new AppError(409, 'ROOM_FULL', 'This meeting already has two participants.');
}

export async function getAuthorizedMeeting(
  roomId: string,
  sessionHash: string | undefined,
  options?: { allowEndedForMember?: boolean },
): Promise<AuthorizedMembership> {
  const doc = await MeetingModel.findById(roomId).lean<MeetingDocument | null>();
  if (!doc) {
    throw new AppError(404, 'MEETING_NOT_FOUND', 'This meeting link is invalid.');
  }

  const membership = resolveMembership(doc, sessionHash);
  if (options?.allowEndedForMember && doc.status === 'ended' && membership) {
    return { meeting: doc, role: membership.role, participant: membership.participant };
  }

  assertMeetingOpen(doc);

  if (!membership) {
    throw new AppError(403, 'FORBIDDEN', 'You are not authorized to access this meeting.');
  }

  return {
    meeting: doc,
    role: membership.role,
    participant: membership.participant,
  };
}

export async function getParticipants(
  roomId: string,
  sessionHash: string | undefined,
): Promise<PublicParticipant[]> {
  const { meeting } = await getAuthorizedMeeting(roomId, sessionHash);
  const liveRoom = presenceService.getRoom(roomId);

  const toPublic = (record: ParticipantRecord, role: ParticipantRole): PublicParticipant => {
    const live = liveRoom?.[role] ?? null;
    return {
      id: record.id,
      displayName: record.displayName,
      role,
      connected: live !== null && live.socketId !== null,
      micEnabled: live?.micEnabled ?? true,
      cameraEnabled: live?.cameraEnabled ?? true,
      lastJoinedAt: record.lastJoinedAt ? record.lastJoinedAt.toISOString() : null,
      lastLeftAt: record.lastLeftAt ? record.lastLeftAt.toISOString() : null,
    };
  };

  const list: PublicParticipant[] = [toPublic(meeting.host, 'host')];
  if (meeting.guest) {
    list.push(toPublic(meeting.guest, 'guest'));
  }
  return list;
}

export async function getMessages(params: {
  roomId: string;
  sessionHash: string | undefined;
  limit: number;
  before?: string;
}): Promise<MessagesResponse> {
  await getAuthorizedMeeting(params.roomId, params.sessionHash);

  const filter: Record<string, unknown> = { roomId: params.roomId };
  if (params.before) {
    const cursor = parseCursor(params.before);
    filter.$or = [
      { createdAt: { $lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, _id: { $lt: cursor.id } },
    ];
  }

  // Fetch newest-first (limit + 1 to detect hasMore), then reverse to chronological order.
  const docs = await MessageModel.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(params.limit + 1)
    .lean<MessageDocument[]>();

  const hasMore = docs.length > params.limit;
  const pageDesc = hasMore ? docs.slice(0, params.limit) : docs;
  const pageChronological = pageDesc.reverse();
  const oldest = pageChronological[0];

  return {
    messages: pageChronological.map(serializeMessage),
    nextCursor: hasMore && oldest ? buildCursor(oldest) : null,
    hasMore,
  };
}

export async function saveMessage(params: {
  roomId: string;
  senderId: string;
  clientMessageId: string;
  text: string;
}): Promise<{ message: ChatMessage; created: boolean }> {
  try {
    const doc = await MessageModel.create({
      roomId: params.roomId,
      senderId: params.senderId,
      clientMessageId: params.clientMessageId,
      text: params.text,
      createdAt: new Date(),
    });
    return { message: serializeMessage(doc.toObject()), created: true };
  } catch (error) {
    const duplicateKey =
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: number }).code === 11000;

    if (duplicateKey) {
      const existing = await MessageModel.findOne({
        roomId: params.roomId,
        senderId: params.senderId,
        clientMessageId: params.clientMessageId,
      }).lean<MessageDocument | null>();

      if (existing) {
        return { message: serializeMessage(existing), created: false };
      }
    }
    throw error;
  }
}

export async function endMeeting(
  roomId: string,
  sessionHash: string | undefined,
): Promise<{ response: EndMeetingResponse; alreadyEnded: boolean }> {
  const { meeting, role } = await getAuthorizedMeeting(roomId, sessionHash, {
    allowEndedForMember: true,
  });

  if (role !== 'host') {
    throw new AppError(403, 'HOST_ONLY', 'Only the host can end the meeting for everyone.');
  }

  if (meeting.status === 'ended') {
    return {
      response: {
        roomId: meeting._id,
        status: 'ended',
        endedAt: (meeting.endedAt ?? new Date()).toISOString(),
      },
      alreadyEnded: true,
    };
  }

  const endedAt = new Date();
  const updated = await MeetingModel.findOneAndUpdate(
    { _id: roomId, status: 'open' },
    { $set: { status: 'ended', endedAt } },
    { returnDocument: 'after' },
  ).lean<MeetingDocument | null>();

  if (!updated) {
    // Another concurrent host request already ended the meeting — return its stored timestamp.
    const latest = await MeetingModel.findById(roomId).lean<MeetingDocument | null>();
    return {
      response: {
        roomId: meeting._id,
        status: 'ended',
        endedAt: (latest?.endedAt ?? endedAt).toISOString(),
      },
      alreadyEnded: true,
    };
  }

  presenceService.clearRoom(roomId);

  return {
    response: {
      roomId: updated._id,
      status: 'ended',
      endedAt: (updated.endedAt ?? endedAt).toISOString(),
    },
    alreadyEnded: false,
  };
}

export async function touchParticipantJoined(roomId: string, role: ParticipantRole): Promise<void> {
  const now = new Date();
  await MeetingModel.updateOne(
    { _id: roomId },
    {
      $set: {
        [`${role}.lastJoinedAt`]: now,
      },
    },
  );
}

export async function touchParticipantLeft(roomId: string, role: ParticipantRole): Promise<void> {
  const now = new Date();
  await MeetingModel.updateOne(
    { _id: roomId },
    {
      $set: {
        [`${role}.lastLeftAt`]: now,
      },
    },
  );
}
