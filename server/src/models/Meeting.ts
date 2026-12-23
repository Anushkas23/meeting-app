import mongoose, { Schema, type Model } from 'mongoose';
import { DISPLAY_NAME_MAX_LENGTH, type MeetingStatus } from '@meetly/shared';

export interface ParticipantRecord {
  id: string;
  displayName: string;
  sessionHash: string;
  firstJoinedAt: Date | null;
  lastJoinedAt: Date | null;
  lastLeftAt: Date | null;
}

export interface MeetingDocument {
  _id: string;
  status: MeetingStatus;
  host: ParticipantRecord;
  guest: ParticipantRecord | null;
  createdAt: Date;
  expiresAt: Date;
  endedAt: Date | null;
}

const participantSchema = new Schema<ParticipantRecord>(
  {
    id: { type: String, required: true },
    displayName: { type: String, required: true, trim: true, maxlength: DISPLAY_NAME_MAX_LENGTH },
    sessionHash: { type: String, required: true },
    firstJoinedAt: { type: Date, default: null },
    lastJoinedAt: { type: Date, default: null },
    lastLeftAt: { type: Date, default: null },
  },
  { _id: false },
);

const meetingSchema = new Schema<MeetingDocument>(
  {
    _id: { type: String, required: true },
    status: { type: String, enum: ['open', 'ended'], default: 'open', required: true },
    host: { type: participantSchema, required: true },
    guest: { type: participantSchema, default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
    expiresAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
  },
  {
    collection: 'meetings',
    versionKey: false,
  },
);

meetingSchema.index({ expiresAt: 1 });

export const MeetingModel: Model<MeetingDocument> =
  mongoose.models.Meeting || mongoose.model<MeetingDocument>('Meeting', meetingSchema);
