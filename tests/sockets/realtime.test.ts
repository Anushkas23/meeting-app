import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { MeetingModel } from '../../server/src/models/Meeting.js';
import { MessageModel } from '../../server/src/models/Message.js';
import { presenceService } from '../../server/src/services/presenceService.js';
import { extractMeetlyCookie, startTestServer, type TestServerContext } from '../helpers/testServer.js';

function connectSocket(baseUrl: string, cookie?: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket = createClient(baseUrl, {
      transports: ['websocket'],
      autoConnect: true,
      reconnection: false,
      extraHeaders: cookie ? { Cookie: cookie } : undefined,
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (err) => {
      socket.disconnect();
      reject(err);
    });
  });
}

function waitForEvent<T>(socket: ClientSocket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timed out waiting for event "${event}"`));
    }, timeoutMs);
    const onEvent = (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    };
    socket.once(event, onEvent);
  });
}

function emitWithAck<T>(socket: ClientSocket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res: T) => resolve(res));
  });
}

describe('Meetly Socket.IO Integration', () => {
  let ctx: TestServerContext;
  const openSockets: ClientSocket[] = [];

  const track = (s: ClientSocket) => {
    openSockets.push(s);
    return s;
  };

  beforeAll(async () => {
    ctx = await startTestServer({ DISCONNECT_GRACE_MS: '1200' });
  });

  afterAll(async () => {
    await ctx?.close();
  });

  beforeEach(async () => {
    while (openSockets.length > 0) {
      openSockets.pop()?.disconnect();
    }
    presenceService.clearAll();
    await MeetingModel.deleteMany({});
    await MessageModel.deleteMany({});
  });

  async function createMeetingWithTwoParticipants() {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Alice' });
    const roomId = created.body.data.roomId as string;
    const hostCookie = extractMeetlyCookie(created.headers['set-cookie']);

    const joined = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/join`)
      .send({ displayName: 'Bob' });
    const guestCookie = extractMeetlyCookie(joined.headers['set-cookie']);

    return {
      roomId,
      hostCookie,
      guestCookie,
      hostId: created.body.data.participantId as string,
      guestId: joined.body.data.participantId as string,
    };
  }

  it('1 & 2. accepts authorized sockets and rejects unauthorized connections/joins', async () => {
    await expect(connectSocket(ctx.baseUrl)).rejects.toThrow(/UNAUTHORIZED/);

    const { roomId, hostCookie } = await createMeetingWithTwoParticipants();
    const otherMeeting = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Eve' });
    const eveCookie = extractMeetlyCookie(otherMeeting.headers['set-cookie']);

    const hostSocket = track(await connectSocket(ctx.baseUrl, hostCookie));
    const hostAck = await emitWithAck<{ ok: boolean }>(hostSocket, 'room:join', {
      roomId,
      micEnabled: true,
      cameraEnabled: true,
    });
    expect(hostAck.ok).toBe(true);

    const eveSocket = track(await connectSocket(ctx.baseUrl, eveCookie));
    const eveAck = await emitWithAck<{ ok: boolean; error?: { code: string } }>(eveSocket, 'room:join', {
      roomId,
      micEnabled: true,
      cameraEnabled: true,
    });
    expect(eveAck.ok).toBe(false);
    expect(eveAck.error?.code).toBe('FORBIDDEN');
  });

  it('3 & 4. emits peer:joined, call:ready, and peer:left events', async () => {
    const { roomId, hostCookie, guestCookie, guestId } = await createMeetingWithTwoParticipants();

    const hostSocket = track(await connectSocket(ctx.baseUrl, hostCookie));
    await emitWithAck(hostSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: true });

    const peerJoinedPromise = waitForEvent<{ participant: { id: string } }>(hostSocket, 'peer:joined');
    const hostReadyPromise = waitForEvent<{ callId: string; role: string }>(hostSocket, 'call:ready');

    const guestSocket = track(await connectSocket(ctx.baseUrl, guestCookie));
    const guestReadyPromise = waitForEvent<{ callId: string; role: string }>(guestSocket, 'call:ready');
    await emitWithAck(guestSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: false });

    const peerJoined = await peerJoinedPromise;
    const hostReady = await hostReadyPromise;
    const guestReady = await guestReadyPromise;

    expect(peerJoined.participant.id).toBe(guestId);
    expect(hostReady.role).toBe('host');
    expect(guestReady.role).toBe('guest');
    expect(hostReady.callId).toBe(guestReady.callId);

    const peerLeftPromise = waitForEvent<{ participantId: string; reason: string }>(hostSocket, 'peer:left');
    await emitWithAck(guestSocket, 'room:leave', { roomId });
    const peerLeft = await peerLeftPromise;
    expect(peerLeft.participantId).toBe(guestId);
    expect(peerLeft.reason).toBe('left');
  });

  it('5 & 6. relays signaling within the same room and blocks cross-room signaling', async () => {
    const roomA = await createMeetingWithTwoParticipants();
    const roomB = await createMeetingWithTwoParticipants();

    const hostA = track(await connectSocket(ctx.baseUrl, roomA.hostCookie));
    const guestA = track(await connectSocket(ctx.baseUrl, roomA.guestCookie));
    const guestB = track(await connectSocket(ctx.baseUrl, roomB.guestCookie));

    const hostAReadyP = waitForEvent<{ callId: string }>(hostA, 'call:ready');
    await emitWithAck(hostA, 'room:join', { roomId: roomA.roomId, micEnabled: true, cameraEnabled: true });
    await emitWithAck(guestA, 'room:join', { roomId: roomA.roomId, micEnabled: true, cameraEnabled: true });
    await emitWithAck(guestB, 'room:join', { roomId: roomB.roomId, micEnabled: true, cameraEnabled: true });

    const { callId } = await hostAReadyP;

    const offerReceivedP = waitForEvent<{ callId: string; sdp: { type: string; sdp: string } }>(
      guestA,
      'signal:offer',
    );
    hostA.emit('signal:offer', {
      roomId: roomA.roomId,
      callId,
      sdp: { type: 'offer', sdp: 'v=0\r\nm=audio 9 RTP/SAVPF 111\r\n' },
    });
    const offerReceived = await offerReceivedP;
    expect(offerReceived.callId).toBe(callId);

    const answerReceivedP = waitForEvent<{ callId: string; sdp: { type: string } }>(
      hostA,
      'signal:answer',
    );
    guestA.emit('signal:answer', {
      roomId: roomA.roomId,
      callId,
      sdp: { type: 'answer', sdp: 'v=0\r\nm=audio 9 RTP/SAVPF 111\r\n' },
    });
    expect((await answerReceivedP).callId).toBe(callId);

    // Cross-room signaling attempt must be rejected with CROSS_ROOM_SIGNAL error.
    const crossErrorP = waitForEvent<{ code: string }>(hostA, 'room:error');
    hostA.emit('signal:offer', {
      roomId: roomB.roomId,
      callId,
      sdp: { type: 'offer', sdp: 'v=0\r\n' },
    });
    expect((await crossErrorP).code).toBe('CROSS_ROOM_SIGNAL');
  });

  it('7 & 8. persists chat messages and prevents duplicates via clientMessageId', async () => {
    const { roomId, hostCookie, guestCookie } = await createMeetingWithTwoParticipants();
    const hostSocket = track(await connectSocket(ctx.baseUrl, hostCookie));
    const guestSocket = track(await connectSocket(ctx.baseUrl, guestCookie));

    await emitWithAck(hostSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: true });
    await emitWithAck(guestSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: true });

    const msgP = waitForEvent<{ id: string; text: string }>(guestSocket, 'chat:message');
    const ack1 = await emitWithAck<{ ok: boolean; data: { id: string } }>(hostSocket, 'chat:send', {
      roomId,
      clientMessageId: 'client_msg_idempotent_1',
      text: 'Hello from host!',
    });
    expect(ack1.ok).toBe(true);
    expect((await msgP).text).toBe('Hello from host!');

    // Retry same clientMessageId — must return the exact same DB document without duplicating.
    const ack2 = await emitWithAck<{ ok: boolean; data: { id: string } }>(hostSocket, 'chat:send', {
      roomId,
      clientMessageId: 'client_msg_idempotent_1',
      text: 'Hello from host!',
    });
    expect(ack2.ok).toBe(true);
    expect(ack2.data.id).toBe(ack1.data.id);

    const count = await MessageModel.countDocuments({ roomId });
    expect(count).toBe(1);
  });

  it('9. protects active socket from stale socket disconnect during refresh', async () => {
    const { roomId, hostCookie, guestCookie } = await createMeetingWithTwoParticipants();
    const guestSocket = track(await connectSocket(ctx.baseUrl, guestCookie));
    await emitWithAck(guestSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: true });

    const oldHostSocket = track(await connectSocket(ctx.baseUrl, hostCookie));
    await emitWithAck(oldHostSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: true });

    let peerLeftFired = false;
    guestSocket.on('peer:left', () => {
      peerLeftFired = true;
    });

    const replacedErrorP = waitForEvent<{ code: string }>(oldHostSocket, 'room:error');
    const newHostSocket = track(await connectSocket(ctx.baseUrl, hostCookie));
    await emitWithAck(newHostSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: true });

    expect((await replacedErrorP).code).toBe('SESSION_REPLACED');

    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(peerLeftFired).toBe(false);
    expect(presenceService.isCurrentSocket(roomId, 'host', newHostSocket.id ?? '')).toBe(true);
  });

  it('10. broadcasts room:ended to participants when host ends the meeting', async () => {
    const { roomId, hostCookie, guestCookie } = await createMeetingWithTwoParticipants();
    const hostSocket = track(await connectSocket(ctx.baseUrl, hostCookie));
    const guestSocket = track(await connectSocket(ctx.baseUrl, guestCookie));

    await emitWithAck(hostSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: true });
    await emitWithAck(guestSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: true });

    const endedPromise = waitForEvent<{ roomId: string; reason: string }>(guestSocket, 'room:ended');
    const endRes = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/end`)
      .set('Cookie', hostCookie);
    expect(endRes.status).toBe(200);

    const endedPayload = await endedPromise;
    expect(endedPayload.roomId).toBe(roomId);
    expect(endedPayload.reason).toBe('host_ended');
  });

  it('11. handles unexpected disconnect grace period and reconnect room restoration', async () => {
    const { roomId, hostCookie, guestCookie, guestId } = await createMeetingWithTwoParticipants();
    const hostSocket = track(await connectSocket(ctx.baseUrl, hostCookie));
    const guestSocket = track(await connectSocket(ctx.baseUrl, guestCookie));

    await emitWithAck(hostSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: true });
    await emitWithAck(guestSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: true });

    const reconnectingP = waitForEvent<{ participantId: string }>(hostSocket, 'peer:reconnecting');
    guestSocket.disconnect();
    const reconnecting = await reconnectingP;
    expect(reconnecting.participantId).toBe(guestId);

    // Reconnect within grace period (1200ms).
    const rejoinedP = waitForEvent<{ participant: { id: string } }>(hostSocket, 'peer:joined');
    const guestSocket2 = track(await connectSocket(ctx.baseUrl, guestCookie));
    await emitWithAck(guestSocket2, 'room:join', {
      roomId,
      micEnabled: true,
      cameraEnabled: true,
      preserveCall: true,
    });
    const rejoined = await rejoinedP;
    expect(rejoined.participant.id).toBe(guestId);
  });

  it('12. reports throttled=true when call:retry hits the cooldown window', async () => {
    const { roomId, hostCookie, guestCookie } = await createMeetingWithTwoParticipants();
    const hostSocket = track(await connectSocket(ctx.baseUrl, hostCookie));
    const guestSocket = track(await connectSocket(ctx.baseUrl, guestCookie));

    await emitWithAck(hostSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: true });
    await emitWithAck(guestSocket, 'room:join', { roomId, micEnabled: true, cameraEnabled: true });

    const first = await emitWithAck<{ ok: boolean; data: { callId: string | null; throttled?: boolean } }>(
      hostSocket,
      'call:retry',
      { roomId, reason: 'test_1' },
    );
    expect(first.ok).toBe(true);
    expect(first.data.throttled).toBe(false);

    const second = await emitWithAck<{ ok: boolean; data: { callId: string | null; throttled?: boolean } }>(
      hostSocket,
      'call:retry',
      { roomId, reason: 'test_2' },
    );
    expect(second.ok).toBe(true);
    expect(second.data.throttled).toBe(true);
  });
});
