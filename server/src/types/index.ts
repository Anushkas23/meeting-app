import type { ParticipantRole } from '@meetly/shared';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      sessionToken?: string;
      sessionHash?: string;
    }
  }
}

export interface AuthenticatedSocketData {
  sessionHash: string;
  activeRoomId: string | null;
  participantId: string | null;
  role: ParticipantRole | null;
  displayName: string | null;
}

export {};
