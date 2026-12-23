# Meetly System Architecture

Meetly uses a **modular monolithic architecture** designed for simplicity, reliability, and clear interview explainability.

One Node.js process serves:
- The compiled React frontend (`client/dist`)
- REST API endpoints (`server/src/routes/`)
- Socket.IO real-time signaling and chat (`server/src/sockets/`)

All audio and video travel directly **browser-to-browser via WebRTC** (with managed STUN/TURN fallback). Media frames never pass through Express or Socket.IO and are never stored in MongoDB.

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
  A["Participant A (React)"] <-->|"WebRTC Audio / Video"| B["Participant B (React)"]
  A -.->|"Connectivity Fallback"| STUN["STUN / TURN (Cloudflare)"]
  B -.->|"Connectivity Fallback"| STUN
  A <-->|"REST API + Socket.IO"| BE["Node.js + Express + Socket.IO"]
  B <-->|"REST API + Socket.IO"| BE
  BE -->|"Room / Participant / Chat"| DB[("MongoDB Atlas")]
  BE -.->|"Short-lived TURN creds"| STUN
```

---

## 2. Meeting Creation & Atomic Guest Joining

```mermaid
sequenceDiagram
  actor Host
  actor Guest
  actor Third as Third User
  participant API as Express API
  participant DB as MongoDB

  Host->>API: POST /api/meetings { displayName }
  API->>DB: Insert Meeting (status: open, host, guest: null)
  API-->>Host: 201 Created + Set-Cookie (HttpOnly) + inviteUrl

  Guest->>API: GET /api/meetings/:roomId
  API->>DB: Read Meeting (do NOT claim guest seat)
  API-->>Guest: 200 OK { canJoin: true, isFull: false } + Set-Cookie

  Guest->>API: POST /api/meetings/:roomId/join { displayName }
  API->>DB: findOneAndUpdate({ _id, status: open, guest: null }, { $set: { guest } })
  API-->>Guest: 200 OK { role: "guest", participantId }

  Third->>API: POST /api/meetings/:roomId/join { displayName }
  API->>DB: findOneAndUpdate(... guest: null) -> null
  API-->>Third: 409 Conflict (ROOM_FULL)
```

---

## 3. WebRTC Signaling Sequence

The **host** is always the designated offer creator to avoid offer glare/collisions. Both peers pre-negotiate `audio` and `video` `sendrecv` transceivers so users can join without a camera and enable it later using `replaceTrack()`.

```mermaid
sequenceDiagram
  participant Host as Host Browser
  participant IO as Socket.IO Server
  participant Guest as Guest Browser

  Host->>IO: room:join { roomId, micEnabled, cameraEnabled }
  Guest->>IO: room:join { roomId, micEnabled, cameraEnabled }
  IO->>IO: Generate new callId (presenceService.startNewCall)
  IO-->>Host: call:ready { callId, role: "host", peer }
  IO-->>Guest: call:ready { callId, role: "guest", peer }

  Host->>Host: Fetch /ice-servers, createOffer(), setLocalDescription()
  Host->>IO: signal:offer { roomId, callId, sdp }
  IO-->>Guest: signal:offer { callId, fromId, sdp }

  Guest->>Guest: Fetch /ice-servers, setRemoteDescription(), flush ICE queue
  Guest->>Guest: createAnswer(), setLocalDescription()
  Guest->>IO: signal:answer { roomId, callId, sdp }
  IO-->>Host: signal:answer { callId, fromId, sdp }

  Host->>IO: signal:ice { roomId, callId, candidate }
  IO-->>Guest: signal:ice { callId, fromId, candidate }
  Guest->>IO: signal:ice { roomId, callId, candidate }
  IO-->>Host: signal:ice { callId, fromId, candidate }

  Host<<->>Guest: Direct WebRTC Media (or via TURN Relay)
```

---

## 4. Persistent Chat Message Flow

```mermaid
sequenceDiagram
  actor Sender
  participant UI as React useChat
  participant IO as Socket.IO Server
  participant DB as MongoDB (messages)
  actor Peer

  Sender->>UI: Type & send message
  UI->>UI: Generate clientMessageId, append status="pending"
  UI->>IO: chat:send { roomId, clientMessageId, text }
  IO->>DB: Insert (unique index: roomId + senderId + clientMessageId)
  alt Duplicate Retry (code 11000)
    DB-->>IO: Return existing persisted document
  else New Message
    IO-->>Peer: chat:message { id, roomId, senderId, clientMessageId, text, createdAt }
    IO-->>Sender: chat:message { ... }
  end
  IO-->>UI: ack { ok: true, data: message }
  UI->>UI: Replace pending item with status="sent"
```

---

## 5. Reconnection & Refresh Flow

```mermaid
flowchart TD
  D["Socket.IO Disconnects"] --> G["Server starts grace timer (DISCONNECT_GRACE_MS = 15s)"]
  G --> E["Server emits peer:reconnecting to other peer"]
  G --> R{"Same participant reconnects in time?"}
  R -->|"Yes (brief blip, WebRTC healthy)"| P["room:join with preserveCall=true -> cancel timer, sync media & missed chat"]
  R -->|"Yes (browser refresh)"| N["Replace old socket cleanly, clear stale data, emit call:ready with new callId"]
  R -->|"No (timeout)"| L["Touch lastLeftAt, remove live slot, emit peer:left (reason: timeout)"]
```

---

## 6. Meeting Termination Flow

```mermaid
sequenceDiagram
  actor Host
  participant API as Express API
  participant DB as MongoDB
  participant IO as Socket.IO Server
  actor Guest

  Host->>API: POST /api/meetings/:roomId/end
  API->>DB: Verify host.sessionHash === caller sessionHash
  API->>DB: Update status = "ended", endedAt = now
  API->>IO: Clear live presence, emit room:ended
  IO-->>Host: room:ended
  IO-->>Guest: room:ended
  IO->>IO: socketsLeave(room)
  Host->>Host: Stop media tracks, close PC, show Meeting Ended screen
  Guest->>Guest: Stop media tracks, close PC, show Meeting Ended screen
```

---

## Key Technical Decisions

| Decision | Rationale |
| --- | --- |
| **React + Vite + TypeScript** | Fast DX, clean component composition, strict type safety shared with the server via `@meetly/shared`. |
| **Express + Socket.IO on one HTTP server** | Simplifies deployment, session cookie sharing, CORS/origin policy, and local proxying — ideal for a modular monolith. |
| **MongoDB + Mongoose** | Document shape fits meetings naturally; atomic `findOneAndUpdate` guarantees race-free guest admission. |
| **Embedded participants in `meetings`** | Every meeting has at most two participants (`host` and `guest`). Embedding avoids joins and makes guest-seat claiming a single atomic write. |
| **Separate `messages` collection** | Chat history can grow unboundedly; a separate indexed collection prevents hitting MongoDB document size limits and supports cursor pagination. |
| **WebRTC peer-to-peer** | Lowest latency and zero server media bandwidth cost for 1:1 calls. |
| **Managed STUN/TURN (Cloudflare)** | Direct P2P fails behind symmetric NATs and strict corporate/mobile firewalls. Short-lived TURN credentials keep calls reliable without exposing permanent API keys. |
| **No user accounts / anonymous cookies** | Matches the assignment goal ("join without creating an account") while still enforcing persistent host/guest identity across refreshes using `HttpOnly`, `SameSite=Lax`, SHA-256 hashed tokens. |
| **Single server instance** | Sufficient for 1:1 interview scope; keeps presence tracking deterministic in `presenceService.ts` without Redis overhead. |

### How Concurrency & Edge Cases Are Handled

- **Atomic room capacity**: `joinMeeting()` in `server/src/services/meetingService.ts` filters on `guest: null` and `'host.sessionHash': { $ne: sessionHash }` in a single `findOneAndUpdate`.
- **Duplicate signaling prevention**: Every call gets a fresh random `callId`. Both server (`signalingHandlers.ts`) and client (`useWebRTC.ts`) drop SDP/ICE messages from outdated `callId`s or stale generation counters.
- **Duplicate chat prevention**: A unique compound index `{ roomId: 1, senderId: 1, clientMessageId: 1 }` in `Message.ts` ensures retried messages never create duplicate DB entries.
- **Stale socket protection**: On refresh, the new socket clears `activeRoomId` on the old socket before disconnecting it, and `disconnect` checks `presenceService.isCurrentSocket()` before starting a grace timer.
- **Server restart recovery**: Meeting records, participant hashes, and chat messages survive restarts in MongoDB. Live presence maps rebuild automatically as clients reconnect; historical timestamps are never treated as proof of online presence.

### Main Limitations

- Anonymous identity is tied to the `meetly_session` cookie. Clearing cookies or switching browsers treats the participant as a new identity and returns `ROOM_FULL` if both slots are already claimed.
- Live room presence lives in process memory, so horizontal scaling requires a shared adapter (see below).
- Without valid TURN credentials configured, calls rely on STUN only and may fail across restrictive NATs or mobile networks.
- Invite links act as capability URLs until both slots are filled; share them privately.

---

## Future Scalability Extensions (Documented Only — Not Implemented)

### A. AI Transcription & Summaries

Because Meetly is currently peer-to-peer, meeting audio never reaches the Express server. To add AI transcription later:

1. Obtain explicit participant consent with clear visual indicators.
2. Capture per-participant audio via an authorized client recording pipeline or a media server (SFU).
3. Stream or upload audio chunks to a speech-to-text service.
4. Process transcription asynchronously via a background queue/worker.
5. Store speaker-attributed transcripts securely with access control and retention limits.
6. Generate structured summaries using an LLM and expose them only to authorized participants.

```text
Consented Audio -> Speech-to-Text Service -> Transcript Storage -> Background Worker -> LLM -> Summary
```

A background job queue and media server become appropriate once transcription latency, reliability, or multi-party audio mixing exceeds what a single client or stateless HTTP request should handle.

### B. Temporary Recordings with Auto-Deletion

1. Require explicit opt-in consent and display a persistent recording badge.
2. Capture media client-side or via an SFU egress worker and upload in chunks.
3. Store video objects in **private object storage** (e.g., S3/R2) — never in MongoDB.
4. Store only metadata (`roomId`, `objectKey`, `expiresAt`, `status`) in MongoDB.
5. Issue short-lived signed download URLs to authorized meeting members only.
6. Configure object-storage lifecycle rules to automatically delete expired recordings, and verify deletion before removing metadata.

> Deleting a MongoDB metadata record alone does **not** delete the underlying recording file in object storage.

### C. Monitoring Contact-Detail Sharing

1. Clearly disclose automated monitoring to participants before joining.
2. Inspect chat messages server-side before broadcasting in `chatHandlers.ts`.
3. Detect common phone number, email, and obfuscated patterns with warnings or moderation actions.
4. Handle false positives gracefully (e.g., order numbers or timestamps) and avoid storing sensitive raw matches unnecessarily.
5. If spoken contact-detail monitoring is required, combine it with consented transcription (Extension A).

> Regex-based detection has inherent limitations — obfuscated text ("nine eight seven...") and image/audio sharing cannot be caught reliably by pattern matching alone.

### D. Horizontal Scaling

- Run multiple Node.js instances behind a load balancer.
- Add `@socket.io/redis-adapter` for cross-instance room broadcasts.
- Move live room presence (`presenceService.ts`) and `callId` generation coordination into Redis.
- Configure sticky sessions if HTTP long-polling fallback is enabled.
- Add MongoDB read/write connection pooling and compound indexes tuned to query patterns.
- Deploy regional TURN infrastructure close to participants.
- Introduce an SFU (e.g., LiveKit / mediasoup) only if group video calling is added later.
