import type { NextFunction, Request, Response } from 'express';
import { getEnv } from '../config/environment.js';
import { SESSION_COOKIE_NAME, extractSessionToken } from '../utils/cookies.js';
import { generateSessionToken, hashSessionToken } from '../utils/crypto.js';

const MIN_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Reads an existing anonymous session cookie without creating a new one. */
export function readSession(req: Request, _res: Response, next: NextFunction): void {
  const token = extractSessionToken(req.headers.cookie);
  if (token) {
    req.sessionToken = token;
    req.sessionHash = hashSessionToken(token);
  }
  next();
}

/** Reuses the existing anonymous session cookie or mints a new HttpOnly 256-bit cookie. */
export function ensureSession(req: Request, res: Response, next: NextFunction): void {
  const existing = extractSessionToken(req.headers.cookie);
  if (existing) {
    req.sessionToken = existing;
    req.sessionHash = hashSessionToken(existing);
    next();
    return;
  }

  const token = generateSessionToken();
  const env = getEnv();
  const isProduction = env.NODE_ENV === 'production';
  const maxAge = Math.max(MIN_COOKIE_MAX_AGE_MS, env.MEETING_EXPIRY_HOURS * 60 * 60 * 1000);

  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge,
  });

  req.sessionToken = token;
  req.sessionHash = hashSessionToken(token);
  next();
}
