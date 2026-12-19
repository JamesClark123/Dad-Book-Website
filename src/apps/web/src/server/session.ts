/**
 * Session plumbing (T023; research R5): opaque 256-bit tokens in an
 * HttpOnly SameSite=Lax cookie, stored server-side as a SHA-256
 * `token_hash` — unkeyed, so no session secret exists and a database leak
 * reveals no usable tokens. The cookie follows `PUBLIC_ORIGIN`'s scheme:
 * on https it is `__Host-tms_session` with `Secure` (the prefix makes the
 * browser refuse any copy set by a sibling subdomain or without `Secure`,
 * so a tossed cookie can't shadow ours), and ONLY that name is read; on
 * plain http (the local compose stack, where WebKit drops `Secure`
 * cookies) it is `tms_session` without `Secure`.
 */

import { createHash, randomBytes } from 'node:crypto';
import {
  type Db,
  SESSION_LIFETIME_MS,
  type ValidatedSession,
  validateSession,
} from '@tms/main-postgres';
import { env } from '../env.js';

/** The cookie's name on plain-http origins. */
export const SESSION_COOKIE_NAME = 'tms_session';
/** The cookie's name on https origins. */
export const SECURE_SESSION_COOKIE_NAME = '__Host-tms_session';

export const generateSessionToken = (): string => randomBytes(32).toString('base64url');

export const hashSessionToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

const isSecureOrigin = (publicOrigin: string): boolean =>
  publicOrigin.startsWith('https://');

export const sessionCookieName = (publicOrigin: string = env.PUBLIC_ORIGIN): string =>
  isSecureOrigin(publicOrigin) ? SECURE_SESSION_COOKIE_NAME : SESSION_COOKIE_NAME;

const cookieAttributes = (
  value: string,
  maxAge: number,
  publicOrigin: string,
): string => {
  const parts = [
    `${sessionCookieName(publicOrigin)}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (isSecureOrigin(publicOrigin)) {
    parts.push('Secure');
  }
  return parts.join('; ');
};

export const serializeSessionCookie = (
  token: string,
  publicOrigin: string = env.PUBLIC_ORIGIN,
): string =>
  cookieAttributes(token, Math.floor(SESSION_LIFETIME_MS / 1000), publicOrigin);

export const clearSessionCookie = (publicOrigin: string = env.PUBLIC_ORIGIN): string =>
  cookieAttributes('', 0, publicOrigin);

/** The raw token from the request's Cookie header under this origin's name, or null. */
export const sessionTokenFromRequest = (
  request: Request,
  publicOrigin: string = env.PUBLIC_ORIGIN,
): string | null => {
  const header = request.headers.get('cookie');
  if (header === null) {
    return null;
  }
  const name = sessionCookieName(publicOrigin);
  for (const pair of header.split(';')) {
    const eq = pair.indexOf('=');
    if (eq === -1 || pair.slice(0, eq).trim() !== name) {
      continue;
    }
    const value = pair.slice(eq + 1).trim();
    return value === '' ? null : value;
  }
  return null;
};

/** The request's valid session (expiry enforced by `validateSession`), or null. */
export const readSession = async (
  request: Request,
  db: Db,
  publicOrigin: string = env.PUBLIC_ORIGIN,
): Promise<ValidatedSession | null> => {
  const token = sessionTokenFromRequest(request, publicOrigin);
  if (token === null) {
    return null;
  }
  return validateSession(db, hashSessionToken(token));
};

/** A session whose account completed any forced password change (FR-018d). */
export const isFullySetUp = (session: ValidatedSession): boolean =>
  !session.mustChangePassword;
