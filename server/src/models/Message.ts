import mongoose, { Schema, Types, type Model } from 'mongoose';
import { MESSAGE_TEXT_MAX_LENGTH } from '@meetly/shared';

export interface MessageDocument {
  _id: Types.ObjectId;
  roomId: string;
  senderId: string;
  clientMessageId: string;
  text: string;
  createdAt: Date;
}

const messageSchema = new Schema<MessageDocument>(
  {
    roomId: { type: String, required: true },
    senderId: { type: String, required: true },
    clientMessageId: { type: String, required: true },
    text: { type: String, required: true, trim: true, maxlength: MESSAGE_TEXT_MAX_LENGTH },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  {
    collection: 'messages',
    versionKey: false,
  },
);

// Prevent duplicate messages when a client retries chat:send with the same clientMessageId.
messageSchema.index({ roomId: 1, senderId: 1, clientMessageId: 1 }, { unique: true });

// Optimize cursor-based chronological chat history pagination.
messageSchema.index({ roomId: 1, createdAt: 1, _id: 1 });

export const MessageModel: Model<MessageDocument> =
  mongoose.models.Message || mongoose.model<MessageDocument>('Message', messageSchema);
