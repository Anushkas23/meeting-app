import type {
  ApiResponse,
  CreateMeetingResponse,
  EndMeetingResponse,
  IceServersResponse,
  JoinMeetingResponse,
  MeetingInfoResponse,
  MessagesResponse,
  ParticipantsResponse,
} from '@meetly/shared';

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Unable to reach the server. Check your connection and try again.');
  }

  let payload: ApiResponse<T> | null = null;
  try {
    payload = (await response.json()) as ApiResponse<T>;
  } catch {
    payload = null;
  }

  if (!response.ok || !payload || !payload.success) {
    const code = payload && !payload.success ? payload.error.code : 'REQUEST_FAILED';
    const message =
      payload && !payload.success
        ? payload.error.message
        : 'Something went wrong. Please try again.';
    throw new ApiClientError(response.status, code, message);
  }

  return payload.data;
}

export const meetingApi = {
  create: (displayName: string) =>
    request<CreateMeetingResponse>('/api/meetings', {
      method: 'POST',
      body: JSON.stringify({ displayName }),
    }),

  getInfo: (roomId: string) =>
    request<MeetingInfoResponse>(`/api/meetings/${encodeURIComponent(roomId)}`),

  join: (roomId: string, displayName: string) =>
    request<JoinMeetingResponse>(`/api/meetings/${encodeURIComponent(roomId)}/join`, {
      method: 'POST',
      body: JSON.stringify({ displayName }),
    }),

  getParticipants: (roomId: string) =>
    request<ParticipantsResponse>(`/api/meetings/${encodeURIComponent(roomId)}/participants`),

  getMessages: (roomId: string, options?: { limit?: number; before?: string }) => {
    const params = new URLSearchParams();
    if (options?.limit) {
      params.set('limit', String(options.limit));
    }
    if (options?.before) {
      params.set('before', options.before);
    }
    const qs = params.toString();
    return request<MessagesResponse>(
      `/api/meetings/${encodeURIComponent(roomId)}/messages${qs ? `?${qs}` : ''}`,
    );
  },

  getIceServers: (roomId: string) =>
    request<IceServersResponse>(`/api/meetings/${encodeURIComponent(roomId)}/ice-servers`, {
      cache: 'no-store',
    }),

  end: (roomId: string) =>
    request<EndMeetingResponse>(`/api/meetings/${encodeURIComponent(roomId)}/end`, {
      method: 'POST',
    }),
};
