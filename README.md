# Meetly

**Simple, private video conversations.**

Meetly is a one-to-one real-time video communication web application built with React, Node.js, Express, Socket.IO, MongoDB, and native WebRTC. Users can create a private meeting without creating an account, share an invitation link, and talk with real-time audio, video, and persistent chat.

- **Live Application URL**: https://meetly-0mn0.onrender.com *(Free Render Web Service backed by MongoDB Atlas — first request after idle may take ~50s to wake; STUN only until TURN keys are configured)*
- **Demo Video URL**: *Not yet recorded — walkthrough script available in [docs/DEMO-SCRIPT.md](docs/DEMO-SCRIPT.md).*

---

## Features

- **Account-free 1:1 meetings**: Create a room with a display name, generate a unique 128-bit invite link, and join from another browser or device.
- **Strict two-participant control**: Host and guest slots enforced via anonymous `HttpOnly` session cookies (SHA-256 hashed in MongoDB) and atomic `findOneAndUpdate` guest admission. Third participants are rejected with `409 ROOM_FULL`.
- **Pre-join lobby**: Validates the room before requesting device permissions; does not claim the guest seat until **Join meeting** is clicked. Includes mirrored local preview, mic/camera toggles, permission errors, and retry.
- **Real WebRTC audio & video**: Pre-negotiated `sendrecv` transceivers, ICE candidate buffering, host-designated offerer (prevents glare), mic mute/unmute, camera disable (stops hardware track + `replaceTrack(null)`), and autoplay-blocked fallback.
- **Persistent real-time chat**: Optimistic UI with pending/failed/retry states, `clientMessageId` idempotency (no duplicates on retry), cursor-based history pagination, unread badge, and plain-text rendering.
- **Leave vs. End Meeting**: Both participants can leave and rejoin while the room stays open. Only the host can permanently end the meeting for everyone.
- **Connection recovery**: Handles browser refreshes, stale socket replacement, 15s Socket.IO disconnect grace period (preserving healthy WebRTC during brief blips), 5s WebRTC disconnect grace timer, capped auto-retries (2 attempts), and manual retry UI.
- **Managed TURN support**: Backend-only short-lived credential generation for Cloudflare Realtime TURN (`GET /api/meetings/:roomId/ice-servers`).

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, Vite 6, TypeScript, Tailwind CSS 4, React Router DOM 7, Lucide React, Socket.IO Client, Native WebRTC & Fetch API |
| Backend | Node.js, Express 4, TypeScript, Socket.IO 4, Mongoose 9, Zod 4, Helmet, `express-rate-limit`, `dotenv` |
| Database | MongoDB (MongoDB Atlas in production) |
| Testing | Vitest, Supertest, Socket.IO Client integration tests, `mongodb-memory-server` |
| Infrastructure | Render Web Service, MongoDB Atlas, Cloudflare Realtime TURN, GitHub |

## Architecture

```mermaid
flowchart LR
  A["Participant A (React)"] <-->|"WebRTC Audio / Video"| B["Participant B (React)"]
  A -.->|"STUN / TURN Fallback"| T["STUN / TURN"]
  B -.->|"STUN / TURN Fallback"| T
  A <-->|"REST API + Socket.IO"| S["Express + Socket.IO"]
  B <-->|"REST API + Socket.IO"| S
  S --> DB[("MongoDB")]
```

Full sequence diagrams and future scalability designs are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Project Structure

```text
├── client/       # React + Vite + TypeScript + Tailwind frontend
├── server/       # Express + Socket.IO + Mongoose backend
├── shared/       # Shared TypeScript types and Zod validation schemas
├── tests/        # Automated API and Socket.IO integration tests
├── docs/         # ARCHITECTURE.md, API.md, DEPLOYMENT.md, INTERVIEW.md, DEMO-SCRIPT.md
├── render.yaml   # Render Web Service blueprint
├── .env.example  # Environment variable template
└── package.json  # npm workspaces root scripts
```

## Local Development Setup

### Prerequisites
- Node.js `>= 20` and npm `>= 10`
- A running MongoDB instance (local `mongod` or MongoDB Atlas dev URI)

### Steps

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment**
   Copy `.env.example` to `.env` and fill in `MONGODB_URI` (and optionally Cloudflare TURN variables):
   ```bash
   cp .env.example .env
   ```

3. **Start frontend and backend together**
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173` (proxies `/api`, `/socket.io`, and `/healthz` to backend)
   - Backend: `http://localhost:5000`

### Available Root Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Runs server (`tsx watch`) and client (`vite`) concurrently |
| `npm run build` | Builds `shared`, `server`, and `client` for production |
| `npm start` | Starts the compiled Express + Socket.IO server serving `client/dist` |
| `npm test` | Runs Vitest API & Socket.IO tests against an isolated in-memory MongoDB |
| `npm run typecheck` | Type-checks `shared`, `server`, and `client` |
| `npm run lint` | Runs ESLint across all workspaces |

## Environment Variables

See [.env.example](.env.example) for full documentation. Key variables:
- `NODE_ENV` (`development` | `test` | `production`)
- `PORT` (default `5000`, injected by Render in production)
- `PUBLIC_ORIGIN` (e.g. `http://localhost:5173` in dev, `https://your-app.onrender.com` in prod)
- `MONGODB_URI` (required)
- `MEETING_EXPIRY_HOURS` (default `24`)
- `DISCONNECT_GRACE_MS` (default `15000`)
- `STUN_URL` (default `stun:stun.l.google.com:19302`)
- `TURN_PROVIDER` (`cloudflare` or blank for STUN-only dev testing)
- `TURN_KEY_ID` & `TURN_API_KEY` (server-side secrets only)

## Database Structure

- **`meetings`**: `_id` (128-bit roomId), `status` (`open` | `ended`), embedded `host` & `guest` (`id`, `displayName`, `sessionHash`, `firstJoinedAt`, `lastJoinedAt`, `lastLeftAt`), `createdAt`, `expiresAt`, `endedAt`.
- **`messages`**: `roomId`, `senderId`, `clientMessageId`, `text`, `createdAt`.
  - Unique index: `{ roomId: 1, senderId: 1, clientMessageId: 1 }` (idempotency)
  - Query index: `{ roomId: 1, createdAt: 1, _id: 1 }` (chronological pagination)

## REST API & Socket.IO Overview

Full request/response schemas and status codes are documented in [docs/API.md](docs/API.md).

- `GET /healthz` — App & MongoDB readiness check
- `POST /api/meetings` — Create room & assign host session cookie
- `GET /api/meetings/:roomId` — Validate room without claiming guest seat
- `POST /api/meetings/:roomId/join` — Rejoin existing member or atomically claim guest slot
- `GET /api/meetings/:roomId/participants` — Authorized participant list + live presence
- `GET /api/meetings/:roomId/messages` — Authorized cursor-paginated chat history
- `GET /api/meetings/:roomId/ice-servers` — Authorized STUN/short-lived TURN config
- `POST /api/meetings/:roomId/end` — Host-only idempotent meeting termination

## Testing

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

Automated tests use `mongodb-memory-server` so they never touch production or development databases.

## Deployment

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for complete Render Web Service, MongoDB Atlas, and Cloudflare Realtime TURN instructions.

## Known Limitations

- Anonymous participant identity is stored in the `meetly_session` browser cookie. Clearing cookies or switching browsers treats the user as a new identity and returns `409 ROOM_FULL` if both slots are already assigned.
- Live Socket.IO presence is held in memory on a single server process.
- Cross-network calls behind strict NATs require valid managed TURN credentials (`TURN_PROVIDER=cloudflare`). Without them, Meetly uses STUN only.
- Expired meetings return `410 MEETING_EXPIRED` at the API level; automatic deletion is not enabled by default because `meetings` and `messages` must be cleaned up together.

## Future Improvements

Documented (not implemented) in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md):
- Consented AI transcription and LLM meeting summaries
- Temporary recordings in private object storage with lifecycle auto-deletion
- Disclosed contact-detail sharing detection
- Horizontal scaling with Redis Socket.IO adapter and regional TURN servers
