import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MeetingModel } from '../../server/src/models/Meeting.js';
import { MessageModel } from '../../server/src/models/Message.js';
import { extractMeetlyCookie, startTestServer, type TestServerContext } from '../helpers/testServer.js';

describe('Meetly REST API', () => {
  let ctx: TestServerContext;

  beforeAll(async () => {
    ctx = await startTestServer();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  beforeEach(async () => {
    await MeetingModel.deleteMany({});
    await MessageModel.deleteMany({});
  });

  it('returns healthy status from /healthz when MongoDB is connected', async () => {
    const res = await request(ctx.httpServer).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.database).toBe('connected');
  });

  it('1. creates a valid meeting and sets an HttpOnly session cookie', async () => {
    const res = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Rahul' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.roomId).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(res.body.data.role).toBe('host');
    expect(res.body.data.inviteUrl).toContain(`/r/${res.body.data.roomId}`);

    const setCookie = res.headers['set-cookie'];
    expect(Array.isArray(setCookie)).toBe(true);
    const cookie = (setCookie as string[])[0] ?? '';
    expect(cookie).toContain('meetly_session=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');

    const stored = await MeetingModel.findById(res.body.data.roomId).lean();
    expect(stored).not.toBeNull();
    expect(stored?.host.displayName).toBe('Rahul');
    expect(stored?.guest).toBeNull();
    expect(stored?.host.sessionHash).toHaveLength(64);
    expect(JSON.stringify(res.body)).not.toContain(stored?.host.sessionHash ?? 'NEVER');
  });

  it('2. rejects an empty display name', async () => {
    const res = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: '   ' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('3. rejects an excessively long display name', async () => {
    const res = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'A'.repeat(51) });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('4. retrieves valid meeting info without claiming guest seat or leaking names', async () => {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Secret Host Name' });
    const roomId = created.body.data.roomId;

    const infoRes = await request(ctx.httpServer).get(`/api/meetings/${roomId}`);
    expect(infoRes.status).toBe(200);
    expect(infoRes.body.data.canJoin).toBe(true);
    expect(infoRes.body.data.isMember).toBe(false);
    expect(infoRes.body.data.isFull).toBe(false);
    expect(JSON.stringify(infoRes.body)).not.toContain('Secret Host Name');

    const stored = await MeetingModel.findById(roomId).lean();
    expect(stored?.guest).toBeNull();
  });

  it('5. rejects an invalid meeting ID', async () => {
    const badFormat = await request(ctx.httpServer).get('/api/meetings/short');
    expect(badFormat.status).toBe(400);

    const notFound = await request(ctx.httpServer).get('/api/meetings/aaaaaaaaaaaaaaaaaaaaaa');
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('MEETING_NOT_FOUND');
  });

  it('6. allows a different browser session to join as guest', async () => {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Host User' });
    const roomId = created.body.data.roomId;

    const joinRes = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/join`)
      .send({ displayName: 'Guest User' });

    expect(joinRes.status).toBe(200);
    expect(joinRes.body.data.role).toBe('guest');
    expect(joinRes.body.data.displayName).toBe('Guest User');
  });

  it('7. allows existing host or guest to rejoin with the same session cookie', async () => {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Host' });
    const hostCookie = extractMeetlyCookie(created.headers['set-cookie']);
    const roomId = created.body.data.roomId;

    const guestJoin = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/join`)
      .send({ displayName: 'Guest' });
    const guestCookie = extractMeetlyCookie(guestJoin.headers['set-cookie']);

    const hostRejoin = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/join`)
      .set('Cookie', hostCookie)
      .send({ displayName: 'Host Renamed' });
    expect(hostRejoin.status).toBe(200);
    expect(hostRejoin.body.data.role).toBe('host');

    const guestRejoin = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/join`)
      .set('Cookie', guestCookie)
      .send({ displayName: 'Guest Returned' });
    expect(guestRejoin.status).toBe(200);
    expect(guestRejoin.body.data.role).toBe('guest');
    expect(guestRejoin.body.data.participantId).toBe(guestJoin.body.data.participantId);
  });

  it('8. rejects a third participant with 409 ROOM_FULL', async () => {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Host' });
    const roomId = created.body.data.roomId;

    await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/join`)
      .send({ displayName: 'Guest' });

    const third = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/join`)
      .send({ displayName: 'Intruder' });

    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe('ROOM_FULL');
  });

  it('9. handles simultaneous guest join attempts atomically', async () => {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Host' });
    const roomId = created.body.data.roomId;

    const attempts = await Promise.all([
      request(ctx.httpServer).post(`/api/meetings/${roomId}/join`).send({ displayName: 'Guest A' }),
      request(ctx.httpServer).post(`/api/meetings/${roomId}/join`).send({ displayName: 'Guest B' }),
      request(ctx.httpServer).post(`/api/meetings/${roomId}/join`).send({ displayName: 'Guest C' }),
      request(ctx.httpServer).post(`/api/meetings/${roomId}/join`).send({ displayName: 'Guest D' }),
    ]);

    const succeeded = attempts.filter((res) => res.status === 200);
    const rejected = attempts.filter((res) => res.status === 409);

    expect(succeeded).toHaveLength(1);
    expect(rejected).toHaveLength(3);
  });

  it('10. rejects unauthorized participant list and ICE server access', async () => {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Host' });
    const hostCookie = extractMeetlyCookie(created.headers['set-cookie']);
    const roomId = created.body.data.roomId;

    const unauthParticipants = await request(ctx.httpServer).get(`/api/meetings/${roomId}/participants`);
    expect(unauthParticipants.status).toBe(403);

    const unauthIce = await request(ctx.httpServer).get(`/api/meetings/${roomId}/ice-servers`);
    expect(unauthIce.status).toBe(403);

    const authIce = await request(ctx.httpServer)
      .get(`/api/meetings/${roomId}/ice-servers`)
      .set('Cookie', hostCookie);
    expect(authIce.status).toBe(200);
    expect(authIce.headers['cache-control']).toContain('no-store');
    expect(Array.isArray(authIce.body.data.iceServers)).toBe(true);
    expect(authIce.body.data.turnConfigured).toBe(false);
    expect(authIce.body.data.iceServers[0]?.urls).toEqual([
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
    ]);
  });

  it('11. rejects unauthorized chat history access', async () => {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Host' });
    const roomId = created.body.data.roomId;

    const res = await request(ctx.httpServer).get(`/api/meetings/${roomId}/messages`);
    expect(res.status).toBe(403);
  });

  it('12. allows only host to end the meeting and makes host end idempotent', async () => {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Host' });
    const hostCookie = extractMeetlyCookie(created.headers['set-cookie']);
    const roomId = created.body.data.roomId;

    const guestJoin = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/join`)
      .send({ displayName: 'Guest' });
    const guestCookie = extractMeetlyCookie(guestJoin.headers['set-cookie']);

    const guestEnd = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/end`)
      .set('Cookie', guestCookie);
    expect(guestEnd.status).toBe(403);
    expect(guestEnd.body.error.code).toBe('HOST_ONLY');

    const hostEnd1 = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/end`)
      .set('Cookie', hostCookie);
    expect(hostEnd1.status).toBe(200);
    expect(hostEnd1.body.data.status).toBe('ended');

    const hostEnd2 = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/end`)
      .set('Cookie', hostCookie);
    expect(hostEnd2.status).toBe(200);
    expect(hostEnd2.body.data.status).toBe('ended');
  });

  it('13. rejects joins after meeting termination', async () => {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Host' });
    const hostCookie = extractMeetlyCookie(created.headers['set-cookie']);
    const roomId = created.body.data.roomId;

    await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/end`)
      .set('Cookie', hostCookie);

    const joinAfterEnd = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/join`)
      .send({ displayName: 'Late Guest' });
    expect(joinAfterEnd.status).toBe(410);
    expect(joinAfterEnd.body.error.code).toBe('MEETING_ENDED');
  });

  it('14. rejects expired meetings', async () => {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Host' });
    const roomId = created.body.data.roomId;

    await MeetingModel.updateOne(
      { _id: roomId },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } },
    );

    const getRes = await request(ctx.httpServer).get(`/api/meetings/${roomId}`);
    expect(getRes.status).toBe(410);
    expect(getRes.body.error.code).toBe('MEETING_EXPIRED');

    const joinRes = await request(ctx.httpServer)
      .post(`/api/meetings/${roomId}/join`)
      .send({ displayName: 'Guest' });
    expect(joinRes.status).toBe(410);
    expect(joinRes.body.error.code).toBe('MEETING_EXPIRED');
  });

  it('15. retrieves paginated chat history in chronological order', async () => {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Host' });
    const hostCookie = extractMeetlyCookie(created.headers['set-cookie']);
    const roomId = created.body.data.roomId;
    const hostId = created.body.data.participantId;

    const baseTime = Date.now() - 10_000;
    await MessageModel.insertMany(
      Array.from({ length: 5 }, (_, idx) => ({
        roomId,
        senderId: hostId,
        clientMessageId: `msg_seed_${idx}_0000`,
        text: `Message ${idx + 1}`,
        createdAt: new Date(baseTime + idx * 1000),
      })),
    );

    const page1 = await request(ctx.httpServer)
      .get(`/api/meetings/${roomId}/messages?limit=2`)
      .set('Cookie', hostCookie);
    expect(page1.status).toBe(200);
    expect(page1.body.data.hasMore).toBe(true);
    expect(page1.body.data.messages.map((m: { text: string }) => m.text)).toEqual([
      'Message 4',
      'Message 5',
    ]);

    const page2 = await request(ctx.httpServer)
      .get(`/api/meetings/${roomId}/messages?limit=2&before=${page1.body.data.nextCursor}`)
      .set('Cookie', hostCookie);
    expect(page2.status).toBe(200);
    expect(page2.body.data.hasMore).toBe(true);
    expect(page2.body.data.messages.map((m: { text: string }) => m.text)).toEqual([
      'Message 2',
      'Message 3',
    ]);
  });

  it('returns 413 PAYLOAD_TOO_LARGE for oversized JSON bodies', async () => {
    const res = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'A'.repeat(40_000) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects state-changing API requests from untrusted Origin headers', async () => {
    const res = await request(ctx.httpServer)
      .post('/api/meetings')
      .set('Origin', 'https://evil.example.com')
      .send({ displayName: 'Mallory' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INVALID_ORIGIN');
  });

  it('returns identical endedAt for concurrent host endMeeting requests', async () => {
    const created = await request(ctx.httpServer)
      .post('/api/meetings')
      .send({ displayName: 'Host' });
    const hostCookie = extractMeetlyCookie(created.headers['set-cookie']);
    const roomId = created.body.data.roomId;

    const [end1, end2] = await Promise.all([
      request(ctx.httpServer).post(`/api/meetings/${roomId}/end`).set('Cookie', hostCookie),
      request(ctx.httpServer).post(`/api/meetings/${roomId}/end`).set('Cookie', hostCookie),
    ]);

    expect(end1.status).toBe(200);
    expect(end2.status).toBe(200);
    expect(end1.body.data.endedAt).toBe(end2.body.data.endedAt);
  });
});
