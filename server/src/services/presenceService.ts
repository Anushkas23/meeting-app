import type { ParticipantRole, PublicParticipant } from '@meetly/shared';
import { generateCallId } from '../utils/crypto.js';

export interface LiveParticipantSlot {
  socketId: string | null;
  participantId: string;
  displayName: string;
  role: ParticipantRole;
  micEnabled: boolean;
  cameraEnabled: boolean;
  disconnectTimer: NodeJS.Timeout | null;
}

export interface LiveRoomState {
  roomId: string;
  host: LiveParticipantSlot | null;
  guest: LiveParticipantSlot | null;
  activeCallId: string | null;
  lastRetryAt: number;
}

export interface AttachSocketResult {
  room: LiveRoomState;
  slot: LiveParticipantSlot;
  replacedSocketId: string | null;
  wasReconnecting: boolean;
}

const RETRY_COOLDOWN_MS = 1200;

class PresenceService {
  private readonly rooms = new Map<string, LiveRoomState>();

  private getOrCreateRoom(roomId: string): LiveRoomState {
    let room = this.rooms.get(roomId);
    if (!room) {
      room = {
        roomId,
        host: null,
        guest: null,
        activeCallId: null,
        lastRetryAt: 0,
      };
      this.rooms.set(roomId, room);
    }
    return room;
  }

  public getRoom(roomId: string): LiveRoomState | null {
    return this.rooms.get(roomId) ?? null;
  }

  public getSlot(roomId: string, role: ParticipantRole): LiveParticipantSlot | null {
    const room = this.rooms.get(roomId);
    return room ? room[role] : null;
  }

  public getPeerSlot(roomId: string, role: ParticipantRole): LiveParticipantSlot | null {
    const peerRole: ParticipantRole = role === 'host' ? 'guest' : 'host';
    return this.getSlot(roomId, peerRole);
  }

  public attachSocket(params: {
    roomId: string;
    role: ParticipantRole;
    participantId: string;
    displayName: string;
    socketId: string;
    micEnabled: boolean;
    cameraEnabled: boolean;
  }): AttachSocketResult {
    const room = this.getOrCreateRoom(params.roomId);
    const existing = room[params.role];

    let replacedSocketId: string | null = null;
    let wasReconnecting = false;

    if (existing) {
      if (existing.disconnectTimer) {
        clearTimeout(existing.disconnectTimer);
        existing.disconnectTimer = null;
        wasReconnecting = true;
      }
      if (existing.socketId && existing.socketId !== params.socketId) {
        replacedSocketId = existing.socketId;
      }
    }

    const slot: LiveParticipantSlot = {
      socketId: params.socketId,
      participantId: params.participantId,
      displayName: params.displayName,
      role: params.role,
      micEnabled: params.micEnabled,
      cameraEnabled: params.cameraEnabled,
      disconnectTimer: null,
    };

    room[params.role] = slot;
    return { room, slot, replacedSocketId, wasReconnecting };
  }

  public isCurrentSocket(roomId: string, role: ParticipantRole, socketId: string): boolean {
    const slot = this.getSlot(roomId, role);
    return slot !== null && slot.socketId === socketId;
  }

  public updateMediaState(
    roomId: string,
    role: ParticipantRole,
    socketId: string,
    micEnabled: boolean,
    cameraEnabled: boolean,
  ): LiveParticipantSlot | null {
    const slot = this.getSlot(roomId, role);
    if (!slot || slot.socketId !== socketId) {
      return null;
    }
    slot.micEnabled = micEnabled;
    slot.cameraEnabled = cameraEnabled;
    return slot;
  }

  public startNewCall(roomId: string): string | null {
    const room = this.rooms.get(roomId);
    if (!room || !room.host?.socketId || !room.guest?.socketId) {
      return null;
    }
    room.activeCallId = generateCallId();
    return room.activeCallId;
  }

  public canRetryCall(roomId: string, now = Date.now()): boolean {
    const room = this.rooms.get(roomId);
    if (!room || !room.host?.socketId || !room.guest?.socketId) {
      return false;
    }
    if (now - room.lastRetryAt < RETRY_COOLDOWN_MS) {
      return false;
    }
    room.lastRetryAt = now;
    return true;
  }

  public isActiveCall(roomId: string, callId: string): boolean {
    const room = this.rooms.get(roomId);
    return Boolean(room && room.activeCallId && room.activeCallId === callId);
  }

  public removeSocketImmediately(roomId: string, role: ParticipantRole, socketId: string): boolean {
    const room = this.rooms.get(roomId);
    const slot = room?.[role];
    if (!room || !slot || slot.socketId !== socketId) {
      return false;
    }

    if (slot.disconnectTimer) {
      clearTimeout(slot.disconnectTimer);
      slot.disconnectTimer = null;
    }

    room[role] = null;
    room.activeCallId = null;
    this.cleanupIfEmpty(roomId);
    return true;
  }

  public scheduleDisconnect(
    roomId: string,
    role: ParticipantRole,
    socketId: string,
    graceMs: number,
    onTimeout: () => void,
  ): boolean {
    const room = this.rooms.get(roomId);
    const slot = room?.[role];
    if (!room || !slot || slot.socketId !== socketId) {
      return false;
    }

    if (slot.disconnectTimer) {
      clearTimeout(slot.disconnectTimer);
    }

    slot.socketId = null;
    slot.disconnectTimer = setTimeout(() => {
      const latestRoom = this.rooms.get(roomId);
      const latestSlot = latestRoom?.[role];
      if (!latestRoom || latestSlot !== slot || latestSlot.socketId !== null) {
        return;
      }
      latestRoom[role] = null;
      latestRoom.activeCallId = null;
      this.cleanupIfEmpty(roomId);
      onTimeout();
    }, graceMs);

    return true;
  }

  public clearRoom(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) {
      return;
    }
    if (room.host?.disconnectTimer) {
      clearTimeout(room.host.disconnectTimer);
    }
    if (room.guest?.disconnectTimer) {
      clearTimeout(room.guest.disconnectTimer);
    }
    this.rooms.delete(roomId);
  }

  public clearAll(): void {
    for (const roomId of this.rooms.keys()) {
      this.clearRoom(roomId);
    }
  }

  private cleanupIfEmpty(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (room && !room.host && !room.guest) {
      this.rooms.delete(roomId);
    }
  }

  public toPublicParticipant(slot: LiveParticipantSlot): PublicParticipant {
    return {
      id: slot.participantId,
      displayName: slot.displayName,
      role: slot.role,
      connected: slot.socketId !== null,
      micEnabled: slot.micEnabled,
      cameraEnabled: slot.cameraEnabled,
      lastJoinedAt: null,
      lastLeftAt: null,
    };
  }
}

export const presenceService = new PresenceService();
