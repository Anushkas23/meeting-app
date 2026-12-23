# Meetly REST API & Socket.IO Reference

Base path for REST endpoints: `/api`
Health endpoint: `/healthz`

All REST endpoints return a consistent JSON envelope.

### Success Response

```json
{
  "success": true,
  "data": {}
}
```

### Error Response

```json
{
  "success": false,
  "error": {
    "code": "ROOM_FULL",
    "message": "This meeting already has two participants."
  }
}
```

### Authentication Model

Meetly uses an anonymous HttpOnly session cookie (`meetly_session`) containing a 256-bit random token:
- Attributes: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` (in production), 7-day max age.
- Storage: only the SHA-256 hex digest is stored in MongoDB (`host.sessionHash` / `guest.sessionHash`).
- Raw tokens and digests are never returned in JSON responses.

---

## REST Endpoints

### 1. Health Check

`GET /healthz`

- `200 OK` when Express and MongoDB are ready:
  ```json
  {
    "success": true,
    "data": { "status": "ok", "database": "connected", "uptimeSeconds": 42 }
  }
  ```
- `503 Service Unavailable` when MongoDB is disconnected (`DATABASE_UNAVAILABLE`).

### 2. Create Meeting

`POST /api/meetings`

Creates a new open meeting room, assigns the caller's session as `host`, and mints an anonymous session cookie if one does not exist.

**Request Body**
```json
{ "displayName": "Rahul" }
```

**Response (`201 Created`)**
```json
{
  "success": true,
  "data": {
    "roomId": "<128-bit base64url id>",
    "inviteUrl": "https://your-domain.com/r/<roomId>",
    "role": "host",
    "participantId": "p_<id>",
    "displayName": "Rahul",
    "expiresAt": "2026-12-24T12:00:00.000Z"
  }
}
```

**Errors**: `400 VALIDATION_ERROR`, `429 RATE_LIMITED`.

### 3. Get Meeting Information

`GET /api/meetings/:roomId`

Validates room existence, expiration, and open status. Initializes an anonymous session cookie if missing, **without** claiming the guest seat and **without** exposing participant names or chat history publicly.

**Response (`200 OK`)**
```json
{
  "success": true,
  "data": {
    "roomId": "<roomId>",
    "status": "open",
    "isMember": false,
    "role": null,
    "participantId": null,
    "displayName": null,
    "isFull": false,
    "canJoin": true,
    "expiresAt": "2026-12-24T12:00:00.000Z"
  }
}
```

**Errors**: `400 VALIDATION_ERROR`, `404 MEETING_NOT_FOUND`, `410 MEETING_ENDED`, `410 MEETING_EXPIRED`.

### 4. Join Meeting

`POST /api/meetings/:roomId/join`

- If the caller matches `host.sessionHash` or `guest.sessionHash`, updates their display name and `lastJoinedAt` and returns their existing role (idempotent rejoin).
- Otherwise atomically claims `guest` using `MeetingModel.findOneAndUpdate` with `guest: null` to prevent concurrent third-party race conditions.

**Request Body**
```json
{ "displayName": "Priya" }
```

**Response (`200 OK`)**
```json
{
  "success": true,
  "data": {
    "roomId": "<roomId>",
    "participantId": "p_<id>",
    "displayName": "Priya",
    "role": "guest",
    "expiresAt": "2026-12-24T12:00:00.000Z"
  }
}
```

**Errors**: `400 VALIDATION_ERROR`, `404 MEETING_NOT_FOUND`, `409 ROOM_FULL`, `410 MEETING_ENDED`, `410 MEETING_EXPIRED`, `429 RATE_LIMITED`.

### 5. Get Participants (Authorized Members Only)

`GET /api/meetings/:roomId/participants`

Returns public participant metadata combined with live in-memory presence.

**Response (`200 OK`)**
```json
{
  "success": true,
  "data": {
    "participants": [
      {
        "id": "p_<host>",
        "displayName": "Rahul",
        "role": "host",
        "connected": true,
        "micEnabled": true,
        "cameraEnabled": true,
        "lastJoinedAt": "2026-12-23T12:00:00.000Z",
        "lastLeftAt": null
      }
    ]
  }
}
```

**Errors**: `403 FORBIDDEN`, `404 MEETING_NOT_FOUND`, `410 MEETING_ENDED`, `410 MEETING_EXPIRED`.

### 6. Get Chat History (Authorized Members Only)

`GET /api/meetings/:roomId/messages?limit=50&before=<cursor>`

Returns messages in chronological order using cursor-based pagination (`<epochMs>_<objectId>`).

- `limit`: integer `1..100` (default `50`).
- `before`: optional cursor returned by `nextCursor`.

**Response (`200 OK`)**
```json
{
  "success": true,
  "data": {
    "messages": [
      {
        "id": "6769...",
        "roomId": "<roomId>",
        "senderId": "p_<id>",
        "clientMessageId": "msg_...",
        "text": "Hello!",
        "createdAt": "2026-12-23T12:01:00.000Z"
      }
    ],
    "nextCursor": null,
    "hasMore": false
  }
}
```

**Errors**: `400 INVALID_CURSOR`, `403 FORBIDDEN`, `404 MEETING_NOT_FOUND`, `410 MEETING_ENDED`, `410 MEETING_EXPIRED`.

### 7. Get ICE Server Configuration (Authorized Members Only)

`GET /api/meetings/:roomId/ice-servers`

Returns STUN configuration and (when configured) short-lived Cloudflare Realtime TURN credentials (`ttl: 3600`). Sets `Cache-Control: no-store, private`. Never returns permanent TURN secrets.

**Response (`200 OK`)**
```json
{
  "success": true,
  "data": {
    "iceServers": [
      { "urls": ["stun:stun.l.google.com:19302"] }
    ],
    "turnConfigured": false
  }
}
```

**Errors**: `403 FORBIDDEN`, `404 MEETING_NOT_FOUND`, `410 MEETING_ENDED`, `410 MEETING_EXPIRED`, `429 RATE_LIMITED`.

### 8. End Meeting (Host Only, Idempotent)

`POST /api/meetings/:roomId/end`

Marks the meeting as `ended` in MongoDB, clears live in-memory room state, broadcasts `room:ended` to both participants, and prevents future joins. Repeated calls by the host return `200 OK`.

**Response (`200 OK`)**
```json
{
  "success": true,
  "data": {
    "roomId": "<roomId>",
    "status": "ended",
    "endedAt": "2026-12-23T12:45:00.000Z"
  }
}
```

**Errors**: `403 FORBIDDEN`, `403 HOST_ONLY`, `404 MEETING_NOT_FOUND`.

---

## HTTP Status Codes

| Code | Meaning |
| --- | --- |
| `200` | Success |
| `201` | Meeting created |
| `400` | Invalid input, room ID format, cursor, or malformed JSON |
| `403` | Unauthorized access, non-host calling end, or disallowed origin |
| `404` | Meeting or API endpoint not found |
| `409` | Room already has two participants (`ROOM_FULL`) |
| `410` | Meeting ended or expired |
| `429` | Rate limit exceeded |
| `500` | Internal server error (generic message, no stack trace) |
| `503` | Required dependency (MongoDB) unavailable |

---

## Socket.IO Events

Socket.IO runs on the same HTTP server as Express and authenticates handshakes using the `meetly_session` HttpOnly cookie plus trusted `Origin` verification.

### Client → Server

| Event | Payload | Ack / Behavior |
| --- | --- | --- |
| `room:join` | `{ roomId, micEnabled, cameraEnabled, preserveCall? }` | Verifies membership, replaces any stale socket for the same participant, notifies peer, starts a new `callId` when both peers are connected (unless `preserveCall: true` with an active call). |
| `room:leave` | `{ roomId }` | Removes live socket immediately, updates `lastLeftAt`, emits `peer:left` (`reason: 'left'`). Preserves DB membership for rejoin. |
| `signal:offer` | `{ roomId, callId, sdp }` | Host only. Verifies active room and `callId`, relays to guest. |
| `signal:answer` | `{ roomId, callId, sdp }` | Guest only. Verifies active room and `callId`, relays to host. |
| `signal:ice` | `{ roomId, callId, candidate }` | Verifies active room and `callId`, relays to peer. |
| `media:state` | `{ roomId, micEnabled, cameraEnabled }` | Updates server media state and forwards to peer. |
| `chat:send` | `{ roomId, clientMessageId, text }` | Rate-limited (30 msg / 10s). Persists idempotently in MongoDB, broadcasts `chat:message`, returns ack. |
| `call:retry` | `{ roomId, reason? }` | Cooldown-guarded (1.2s). Generates new `callId` and emits `call:ready` to both peers. |

### Server → Client

| Event | Payload |
| --- | --- |
| `peer:joined` | `{ participant }` |
| `peer:reconnecting` | `{ participantId, graceMs }` |
| `peer:left` | `{ participantId, reason: 'left' \| 'timeout' \| 'disconnected' }` |
| `call:ready` | `{ callId, role, peer }` |
| `signal:offer` | `{ callId, fromId, sdp }` |
| `signal:answer` | `{ callId, fromId, sdp }` |
| `signal:ice` | `{ callId, fromId, candidate }` |
| `media:state` | `{ participantId, micEnabled, cameraEnabled }` |
| `chat:message` | `{ id, roomId, senderId, clientMessageId, text, createdAt }` |
| `room:ended` | `{ roomId, endedAt, reason: 'host_ended' \| 'expired' }` |
| `room:error` | `{ code, message }` |
