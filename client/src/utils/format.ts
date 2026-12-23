import { ROOM_ID_PATTERN } from '@meetly/shared';

export function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) {
    return '?';
  }
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return (parts[0] ?? '').slice(0, 2).toUpperCase();
  }
  return `${(parts[0] ?? '')[0] ?? ''}${(parts[parts.length - 1] ?? '')[0] ?? ''}`.toUpperCase();
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatMessageTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function generateClientMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `msg_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  const random = Math.random().toString(36).slice(2, 14);
  return `msg_${Date.now()}_${random}`;
}

export function extractRoomIdFromInput(rawInput: string): { roomId: string } | { error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { error: 'Please paste a meeting link.' };
  }

  // Allow direct room ID paste as a convenience.
  if (ROOM_ID_PATTERN.test(trimmed)) {
    return { roomId: trimmed };
  }

  try {
    const parsedUrl = new URL(trimmed);
    if (parsedUrl.origin !== window.location.origin) {
      return { error: 'Please enter a valid Meetly link for this application.' };
    }

    const match = parsedUrl.pathname.match(/^\/r\/([A-Za-z0-9_-]{16,64})\/?$/);
    const roomId = match?.[1];
    if (!roomId) {
      return { error: 'This link does not contain a valid meeting ID.' };
    }
    return { roomId };
  } catch {
    const relativeMatch = trimmed.match(/^\/r\/([A-Za-z0-9_-]{16,64})\/?$/);
    const roomId = relativeMatch?.[1];
    if (roomId) {
      return { roomId };
    }
    return { error: 'Please paste a valid Meetly invitation link.' };
  }
}

export function buildInviteUrl(roomId: string): string {
  return `${window.location.origin}/r/${roomId}`;
}

const DISPLAY_NAME_STORAGE_KEY = 'meetly_display_name';

export function getSavedDisplayName(): string {
  try {
    return sessionStorage.getItem(DISPLAY_NAME_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveDisplayName(name: string): void {
  try {
    sessionStorage.setItem(DISPLAY_NAME_STORAGE_KEY, name.trim());
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      document.body.removeChild(textarea);
    }
  }
}
