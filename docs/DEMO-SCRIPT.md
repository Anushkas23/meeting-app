# Meetly Demo Walkthrough Script (5–7 Minutes)

Target duration: ~6 minutes. Practice once before recording and keep two separate browser profiles (or laptop + phone) ready.

---

### 0:00 – 0:30 | Introduction

> "Hi, I'm going to walk through **Meetly** — a one-to-one real-time video calling app built for private conversations without requiring accounts. The goal was to build a reliable, interview-ready product with real WebRTC audio and video, persistent chat, strict two-participant room control, and graceful recovery from network issues or refreshes."

### 0:30 – 1:30 | Meeting Creation and Invitation

*(Start on the Home Page `/`)*

> "Here's the landing page. There's no login flow or clutter — just enter a display name and click **Create meeting**. Behind the scenes, Express generates a 128-bit random room ID, stores the meeting in MongoDB, and sets an `HttpOnly` anonymous session cookie whose SHA-256 hash is saved in the database."

*(Click **Create meeting** → lands on `/r/<roomId>` Lobby)*

> "Before joining the call, Meetly validates the room and shows a pre-join lobby with a live mirrored camera preview and device controls. Importantly, opening a link does *not* claim the guest seat yet — only clicking **Join meeting** does. I'll copy the invite link and join as a guest from a separate browser profile."

*(Copy link → paste in second browser profile → enter name → click **Join meeting** in both)*

### 1:30 – 2:30 | Live Communication & Room Control

*(Show both windows connected, timer ticking)*

> "Now both participants are connected peer-to-peer over WebRTC. The meeting timer only starts once `RTCPeerConnection` reaches `connected`. I can mute and unmute my mic — that toggles the audio track and broadcasts `media:state` to the other peer."

*(Toggle microphone, then toggle camera off and back on)*

> "When I turn the camera off, Meetly stops the physical video track so the camera light actually turns off, and replaces the outgoing sender track with `null`. Because I pre-negotiated audio and video transceivers before creating the offer, turning the camera back on uses `replaceTrack()` without a full SDP renegotiation."

*(Send a chat message in both directions)*

> "Chat messages are sent through Socket.IO with a client-generated `clientMessageId` for idempotency, persisted in MongoDB, and broadcast to the room."

*(Open the same link in a third browser profile / incognito window)*

> "If a third person opens this link and tries to join, MongoDB rejects it atomically and they see a clean **This meeting already has two participants** screen."

### 2:30 – 3:15 | Recovery, Persistence, Leave & End

*(Refresh the guest tab)*

> "When the guest refreshes, the `HttpOnly` session cookie identifies them as the existing guest. The server replaces the stale socket safely so the old socket's disconnect handler can't kick the new session, restores the chat history from MongoDB, and establishes a fresh WebRTC connection using a new `callId`."

*(Click **Leave** on guest, show rejoin screen, rejoin, then click **End for all** as host)*

> "Leave and End are intentionally separate. Leaving stops media capture locally and notifies the peer while keeping the room open so I can rejoin. Ending for everyone is a host-only backend action that sets the meeting to `ended` in MongoDB, broadcasts `room:ended`, stops media on both clients, and permanently blocks the link."

### 3:15 – 4:30 | Architecture Walkthrough

*(Open repo structure and `docs/ARCHITECTURE.md`)*

> "Architecturally, Meetly is a clean modular monolith using npm workspaces: `shared` for Zod schemas and TypeScript types, `client` for React + Vite + Tailwind, and `server` for Express + Socket.IO + Mongoose.
>
> Media flows directly browser-to-browser via WebRTC — we never relay video through Node or store media in MongoDB. Socket.IO only handles signaling (SDP offers/answers, ICE candidates), presence, media state, and chat. Express handles REST lifecycle endpoints and short-lived Cloudflare TURN credential generation so permanent secrets never touch the browser."

### 4:30 – 5:30 | Future Scalability

> "For future extensions — kept intentionally out of scope here — I documented how we'd add:
> 1. **AI transcription & summaries**: consented per-participant audio sent to speech-to-text, stored asynchronously, and summarized by an LLM via a background worker.
> 2. **Temporary recordings**: explicit consent, chunked upload to private object storage with lifecycle deletion rules, and short-lived signed download links.
> 3. **Contact-detail monitoring**: disclosed validation of chat text (and optionally transcripts) with clear awareness of regex false positives.
> 4. **Horizontal scaling**: Redis adapter for Socket.IO, sticky sessions for polling fallback, regional TURN servers, and an SFU only if group calls are added later."

### 5:30 – 6:00 | Conclusion

> "On quality, the backend API and Socket.IO flows are covered by automated Vitest, Supertest, and Socket.IO integration tests against an isolated in-memory MongoDB instance, plus TypeScript strict checks and ESLint. One key limitation to note honestly is that anonymous identity is cookie-bound, so clearing cookies requires a new link, and cross-network relay reliability depends on configuring valid managed TURN credentials in production. Thanks for watching!"
