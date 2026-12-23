import crypto from 'node:crypto';

/** URL-safe cryptographically random room identifier (128 bits of entropy). */
export function generateRoomId(): string {
  return crypto.randomBytes(16).toString('base64url');
}

/** Opaque participant identifier safe to expose within the room. */
export function generateParticipantId(): string {
  return `p_${crypto.randomBytes(12).toString('base64url')}`;
}

/** 256-bit anonymous session token stored in an HttpOnly cookie. */
export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/** Unique generation ID for each WebRTC negotiation attempt. */
export function generateCallId(): string {
  return `c_${crypto.randomBytes(12).toString('base64url')}`;
}

/** One-way SHA-256 hex digest persisted in MongoDB (never the raw token). */
export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}
