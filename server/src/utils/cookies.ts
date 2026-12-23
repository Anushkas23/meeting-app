export const SESSION_COOKIE_NAME = 'meetly_session';

const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) {
    return result;
  }

  for (const part of cookieHeader.split(';')) {
    const separatorIndex = part.indexOf('=');
    if (separatorIndex === -1) {
      continue;
    }
    const key = part.slice(0, separatorIndex).trim();
    const rawValue = part.slice(separatorIndex + 1).trim();
    if (!key) {
      continue;
    }
    try {
      result[key] = decodeURIComponent(rawValue);
    } catch {
      result[key] = rawValue;
    }
  }

  return result;
}

export function isValidSessionToken(token: string | undefined): token is string {
  return typeof token === 'string' && SESSION_TOKEN_PATTERN.test(token);
}

export function extractSessionToken(cookieHeader: string | undefined): string | null {
  const cookies = parseCookies(cookieHeader);
  const candidate = cookies[SESSION_COOKIE_NAME];
  return isValidSessionToken(candidate) ? candidate : null;
}
