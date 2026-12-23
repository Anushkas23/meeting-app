export type LocalMessageStatus = 'pending' | 'sent' | 'failed';

export interface LocalChatMessage {
  id: string | null;
  clientMessageId: string;
  roomId: string;
  senderId: string;
  text: string;
  createdAt: string;
  status: LocalMessageStatus;
  errorMessage?: string;
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
}

export interface MediaIssue {
  kind: 'camera' | 'microphone' | 'both' | 'unsupported';
  message: string;
}
