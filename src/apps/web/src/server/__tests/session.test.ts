import { describe, expect, it, vi } from 'vitest';

// session.ts reads PUBLIC_ORIGIN from env.ts, which parses at import time.
// Inert values so this node unit test runs without a .env (hoisted above
// the imports below).
vi.hoisted(() => {
  process.env.DATABASE_URL ??= 'postgres://unit-test-unused@localhost/unused';
  process.env.TRUST_PROXY ??= '0';
  process.env.PUBLIC_ORIGIN ??= 'http://localhost:3000';
});

import { env } from '../../env.js';
import {
  clearSessionCookie,
  generateSessionToken,
  hashSessionToken,
  isFullySetUp,
  readSession,
  SECURE_SESSION_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  serializeSessionCookie,
  sessionCookieName,
  sessionTokenFromRequest,
} from '../session.js';

const HTTPS = 'https://example.com';
const HTTP = 'http://localhost:3000';

const withCookie = (cookie: string): Request =>
  new Request('http://x/', { headers: { cookie } });

describe('session cookies (research R5)', () => {
  it('https origins use the __Host- name with Secure, Path=/ and no Domain', () => {
    const cookie = serializeSessionCookie('tok', HTTPS);
    expect(cookie.startsWith(`${SECURE_SESSION_COOKIE_NAME}=tok;`)).toBe(true);
    expect(SECURE_SESSION_COOKIE_NAME).toBe('__Host-tms_session');
    expect(cookie).toContain('Path=/');
    expect(cookie).not.toContain('Domain');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('Max-Age=2592000'); // 30 days
  });

  it('plain-HTTP origins use the plain name and omit Secure (WebKit drops it)', () => {
    const cookie = serializeSessionCookie('tok', HTTP);
    expect(cookie.startsWith(`${SESSION_COOKIE_NAME}=tok;`)).toBe(true);
    expect(cookie).not.toContain('Secure');
    expect(sessionCookieName(HTTP)).toBe('tms_session');
    expect(sessionCookieName(HTTPS)).toBe('__Host-tms_session');
  });

  it('defaults to PUBLIC_ORIGIN from env.ts', () => {
    expect(sessionCookieName()).toBe(sessionCookieName(env.PUBLIC_ORIGIN));
    expect(serializeSessionCookie('tok')).toBe(
      serializeSessionCookie('tok', env.PUBLIC_ORIGIN),
    );
    expect(clearSessionCookie()).toBe(clearSessionCookie(env.PUBLIC_ORIGIN));
  });

  it('clears with Max-Age=0 under the same name and attributes', () => {
    const cookie = clearSessionCookie(HTTPS);
    expect(cookie.startsWith(`${SECURE_SESSION_COOKIE_NAME}=;`)).toBe(true);
    expect(cookie).toContain('Max-Age=0');
    expect(cookie).toContain('Secure');
    const plain = clearSessionCookie(HTTP);
    expect(plain.startsWith(`${SESSION_COOKIE_NAME}=;`)).toBe(true);
    expect(plain).not.toContain('Secure');
  });

  it('parses its own cookie out of a crowded header', () => {
    const request = withCookie(`a=b; ${SESSION_COOKIE_NAME}=the-token ; c=d=e`);
    expect(sessionTokenFromRequest(request, HTTP)).toBe('the-token');
  });

  it('on https, reads only the __Host- cookie — a tossed plain one is ignored', () => {
    const tossed = withCookie(`${SESSION_COOKIE_NAME}=attacker`);
    expect(sessionTokenFromRequest(tossed, HTTPS)).toBeNull();
    const both = withCookie(
      `${SESSION_COOKIE_NAME}=attacker; ${SECURE_SESSION_COOKIE_NAME}=mine`,
    );
    expect(sessionTokenFromRequest(both, HTTPS)).toBe('mine');
    // And plain http never reads a __Host- cookie.
    expect(
      sessionTokenFromRequest(withCookie(`${SECURE_SESSION_COOKIE_NAME}=x`), HTTP),
    ).toBeNull();
  });

  it('returns null without a cookie header, without the cookie, or empty', () => {
    expect(sessionTokenFromRequest(new Request('http://x/'), HTTP)).toBeNull();
    expect(sessionTokenFromRequest(withCookie('a=b; junk'), HTTP)).toBeNull();
    expect(
      sessionTokenFromRequest(withCookie(`${SESSION_COOKIE_NAME}=`), HTTP),
    ).toBeNull();
  });

  it('tokens are 256-bit base64url and hash to stable SHA-256 hex', () => {
    const token = generateSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashSessionToken('fixed')).toBe(hashSessionToken('fixed'));
    expect(hashSessionToken('fixed')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('isFullySetUp is the must_change_password gate (FR-018d)', () => {
    expect(isFullySetUp({ accountId: 'a', email: 'e', mustChangePassword: false })).toBe(
      true,
    );
    expect(isFullySetUp({ accountId: 'a', email: 'e', mustChangePassword: true })).toBe(
      false,
    );
  });
});

const untouchableDb = new Proxy(
  {},
  {
    get: () => {
      throw new Error('the store must not be touched');
    },
  },
);

describe('readSession without the cookie', () => {
  it('returns null and never touches the store', async () => {
    await expect(
      readSession(new Request('http://x/'), untouchableDb as never),
    ).resolves.toBeNull();
    await expect(
      readSession(withCookie(`${SESSION_COOKIE_NAME}=t`), untouchableDb as never, HTTPS),
    ).resolves.toBeNull();
  });
});
