import type { IceServerConfig, IceServersResponse } from '@meetly/shared';
import { getEnv } from '../config/environment.js';

interface CloudflareTurnResponse {
  iceServers?: IceServerConfig | IceServerConfig[];
}

const DEFAULT_STUN_URL = 'stun:stun.l.google.com:19302';
const BACKUP_STUN_URL = 'stun:stun1.l.google.com:19302';
const CLOUDFLARE_TURN_TTL_SECONDS = 3600;
const REQUEST_TIMEOUT_MS = 5000;

function buildStunServers(stunUrl: string): IceServerConfig[] {
  const urls = stunUrl
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (urls.length === 0) {
    return [{ urls: [DEFAULT_STUN_URL, BACKUP_STUN_URL] }];
  }

  if (urls.length === 1 && urls[0] === DEFAULT_STUN_URL) {
    urls.push(BACKUP_STUN_URL);
  }

  return [{ urls }];
}

async function fetchCloudflareTurnServers(
  keyId: string,
  apiKey: string,
): Promise<IceServerConfig[] | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const endpoint = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ttl: CLOUDFLARE_TURN_TTL_SECONDS }),
      signal: controller.signal,
    });

    if (!response.ok) {
      console.warn(`[ICE] TURN provider returned HTTP ${response.status}; falling back to STUN.`);
      return null;
    }

    const payload = (await response.json()) as CloudflareTurnResponse;
    const servers = Array.isArray(payload.iceServers)
      ? payload.iceServers
      : payload.iceServers
        ? [payload.iceServers]
        : [];

    const validServers = servers.filter(
      (server) =>
        server &&
        ((typeof server.urls === 'string' && server.urls.length > 0) ||
          (Array.isArray(server.urls) && server.urls.length > 0)),
    );

    return validServers.length > 0 ? validServers : null;
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'unknown';
    console.warn(`[ICE] Failed to fetch TURN credentials (${reason}); falling back to STUN.`);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function getIceServers(): Promise<IceServersResponse> {
  const env = getEnv();
  const stunServers = buildStunServers(env.STUN_URL);

  if (env.TURN_PROVIDER === 'cloudflare' && env.TURN_KEY_ID && env.TURN_API_KEY) {
    const turnServers = await fetchCloudflareTurnServers(env.TURN_KEY_ID, env.TURN_API_KEY);
    if (turnServers) {
      return {
        iceServers: [...stunServers, ...turnServers],
        turnConfigured: true,
      };
    }
  }

  return {
    iceServers: stunServers,
    turnConfigured: false,
  };
}
