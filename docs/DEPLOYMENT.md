# Meetly Deployment Guide

Meetly is built to deploy as a **single Render Web Service** backed by **MongoDB Atlas** and **Cloudflare Realtime TURN** (for reliable cross-network WebRTC fallback).

## 1. Prerequisites

- GitHub repository containing this project.
- MongoDB Atlas account and cluster.
- Render account (Starter always-on plan or equivalent recommended for interviews so the service does not cold-sleep mid-call).
- Cloudflare account with Realtime TURN enabled (optional during initial testing, **required** for guaranteed cross-NAT/mobile-data relay connectivity).

> Note: Check current pricing for Render, MongoDB Atlas, and Cloudflare Realtime TURN before creating paid resources.

## 2. MongoDB Atlas Setup

1. Create a new cluster (e.g., M0 free tier for demo/testing or a dedicated tier for production).
2. Under **Database Access**, create a **database-scoped user** with `readWrite` permission only on the `meetly` database. Do not reuse admin credentials.
3. Under **Network Access**, allow access from your Render service outbound IPs (or `0.0.0.0/0` only temporarily while verifying connectivity, then tighten to Render's outbound IP ranges).
4. Copy the SRV connection string and append the database name:
   ```text
   mongodb+srv://<db_user>:<db_password>@cluster0.xxxxx.mongodb.net/meetly?retryWrites=true&w=majority
   ```
   Never commit this URI to Git.

## 3. Managed TURN Setup (Cloudflare Realtime TURN)

Meetly uses Cloudflare Realtime TURN's short-lived credential API on the backend (`server/src/services/iceServerService.ts`).

1. Open the Cloudflare Dashboard → **Calls / Realtime** → **TURN Keys**.
2. Create a new TURN key.
3. Copy:
   - **Key ID** → `TURN_KEY_ID`
   - **API Token** → `TURN_API_KEY`
4. Set `TURN_PROVIDER=cloudflare`.
5. Never place `TURN_API_KEY` in `client/`, `VITE_*` variables, or Git.

The backend calls:
```text
POST https://rtc.live.cloudflare.com/v1/turn/keys/{TURN_KEY_ID}/credentials/generate-ice-servers
```
with `{ "ttl": 3600 }` and returns temporary UDP/TCP/TLS TURN credentials only to authorized meeting participants (`Cache-Control: no-store, private`).

## 4. Render Web Service Setup

You can use the included `render.yaml` Blueprint or configure manually:

- **Environment**: Node
- **Build Command**: `npm ci --include=dev && npm run build`
- **Start Command**: `npm start`
- **Health Check Path**: `/healthz`

### Required Environment Variables on Render

| Variable | Example Value | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | Enables `Secure` cookies and `trust proxy` |
| `PUBLIC_ORIGIN` | `https://your-service.onrender.com` | Exact HTTPS origin (no trailing slash) |
| `MONGODB_URI` | `mongodb+srv://...` | MongoDB Atlas connection string |
| `MEETING_EXPIRY_HOURS` | `24` | Room expiration window |
| `DISCONNECT_GRACE_MS` | `15000` | Grace period before marking peer as left |
| `STUN_URL` | `stun:stun.l.google.com:19302` | Public STUN fallback |
| `TURN_PROVIDER` | `cloudflare` | Leave blank for STUN-only testing |
| `TURN_KEY_ID` | `<cloudflare-turn-key-id>` | Server-side only |
| `TURN_API_KEY` | `<cloudflare-turn-api-token>` | Server-side secret only |

> `PORT` is injected automatically by Render. The server binds to `0.0.0.0:$PORT`.

## 5. Post-Deployment Verification Checklist

1. **Health Check**: Open `https://your-service.onrender.com/healthz` and verify HTTP `200` with `"database": "connected"`.
2. **HTTPS & Security**: Confirm browser shows a valid TLS certificate and `meetly_session` cookie has `HttpOnly`, `Secure`, and `SameSite=Lax`.
3. **Deep Link Refresh**: Create a meeting, copy `/r/<roomId>`, paste directly into a new tab, and refresh — must return `200` (SPA fallback), never `404`.
4. **API 404 Isolation**: Request `/api/does-not-exist` — must return JSON `404`, not HTML.
5. **Socket.IO over WSS**: Open DevTools → Network → WS and confirm a `wss://` Socket.IO connection establishes cleanly.
6. **TURN Relay Test**: Open DevTools → `chrome://webrtc-internals` on a call across two networks (e.g., Wi-Fi laptop + mobile data phone) and verify `turnConfigured: true` from `/api/meetings/:roomId/ice-servers` and that a `relay` candidate pair can be selected. (To force-test relay temporarily, test locally with `iceTransportPolicy: 'relay'` and restore to `'all'` afterward.)
7. **Two-Device Call**: Verify audio, video, mute/unmute, camera off/on, chat persistence after refresh, third-participant rejection (`409`), leave/rejoin, and host-only end meeting.

## 6. Known Operational Notes

- **Single instance**: Live Socket.IO presence is stored in process memory (`presenceService.ts`). Run a single web instance until a shared Socket.IO adapter (e.g., Redis) is introduced.
- **Data retention**: Expired meetings return `410 MEETING_EXPIRED` immediately. If you later add automatic MongoDB TTL deletion for `meetings`, pair it with a cleanup job that also deletes matching `messages` documents for the same `roomId`.
- **Browser cookies**: Anonymous identity lives in `meetly_session`. Clearing cookies or switching browsers treats the user as a new identity, so a returning guest on a different browser will receive `ROOM_FULL`.
