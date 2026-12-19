import { createClient, type DbClient } from '@tms/main-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { contextFor, runMiddleware } from '../../test-support/middleware.js';
import {
  adminSession,
  seedContent,
  testClient,
  truncateAll,
} from '../../test-support/db.js';
import {
  checkStoreHealth,
  checkStoreHealthCached,
  forgetHealthyStores,
  HEALTHY_CACHE_MS,
  isUploaderRequest,
  storeHealthMiddleware,
  storeIdentity,
  unavailableNoStore,
  UPLOADER_HEADER_VALUE,
} from '../store-health.js';

let client: DbClient;

beforeAll(() => {
  client = testClient();
});

afterAll(async () => {
  await client.sql.end({ timeout: 5 });
});

beforeEach(async () => {
  forgetHealthyStores();
  await truncateAll(client);
  await seedContent(client);
});

describe('storeIdentity (FR-018f)', () => {
  it('redacts credentials and survives an unparseable URL', () => {
    expect(storeIdentity('postgres://user:secret@db:5432/tms')).toBe(
      'postgres://redacted:redacted@db:5432/tms',
    );
    expect(storeIdentity('postgres://db:5432/tms')).not.toContain('redacted');
    expect(storeIdentity('%%%')).toBe('<unparseable DATABASE_URL>');
  });
});

describe('checkStoreHealth (FR-018f)', () => {
  it('is healthy with at least one admin account', async () => {
    const log = vi.fn();
    expect(await checkStoreHealth(client.db, log)).toEqual({ ok: true });
    expect(log).not.toHaveBeenCalled();
  });

  it('zero admin accounts is unhealthy and logs reason + redacted identity', async () => {
    await client.sql`DELETE FROM admin_account`;
    const log = vi.fn();
    const health = await checkStoreHealth(client.db, log);
    expect(health.ok).toBe(false);
    const message = log.mock.calls[0]?.[0] as string;
    expect(message).toContain('zero admin accounts');
    expect(message).not.toContain('tms-local-only');
    expect(message).toContain('holds site content: yes');
  });

  it('an unreachable store is unhealthy with the read failure logged', async () => {
    const broken = createClient(
      'postgres://nobody:nothing@127.0.0.1:1/absent?connect_timeout=1',
      { max: 1 },
    );
    try {
      const log = vi.fn();
      const health = await checkStoreHealth(broken.db, log);
      expect(health.ok).toBe(false);
      expect(log.mock.calls[0]?.[0] as string).toContain('store read failed');
    } finally {
      await broken.sql.end({ timeout: 1 });
    }
  });

  it('logs through console.error by default', async () => {
    await client.sql`DELETE FROM admin_account`;
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await checkStoreHealth(client.db);
      expect(error).toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });
});

describe('checkStoreHealthCached', () => {
  it('reuses a healthy result inside the window, then re-checks', async () => {
    const now = Date.now();
    expect(await checkStoreHealthCached(client.db, now)).toEqual({ ok: true });
    await client.sql`DELETE FROM admin_account`;
    expect(await checkStoreHealthCached(client.db, now + 1)).toEqual({ ok: true });
    const silence = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const later = await checkStoreHealthCached(client.db, now + HEALTHY_CACHE_MS + 1);
      expect(later.ok).toBe(false);
    } finally {
      silence.mockRestore();
    }
  });

  it('never caches an unhealthy result', async () => {
    await client.sql`DELETE FROM admin_account`;
    const silence = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect((await checkStoreHealthCached(client.db)).ok).toBe(false);
    } finally {
      silence.mockRestore();
    }
    await adminSession(client);
    expect(await checkStoreHealthCached(client.db)).toEqual({ ok: true });
  });
});

describe('storeHealthMiddleware (research R17)', () => {
  it('healthy → next() runs', async () => {
    await adminSession(client);
    const response = await runMiddleware(
      [storeHealthMiddleware],
      { request: new Request('http://x/'), context: contextFor(client) },
      () => new Response('page'),
    );
    expect(await response.text()).toBe('page');
  });

  it('unhealthy uploader request → JSON 503 unavailable, no retry delay', async () => {
    await client.sql`DELETE FROM admin_account`;
    const request = new Request('http://x/admin/photos/upload', {
      headers: { 'X-Requested-With': UPLOADER_HEADER_VALUE },
    });
    expect(isUploaderRequest(request)).toBe(true);
    const silence = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const response = await runMiddleware([storeHealthMiddleware], {
        request,
        context: contextFor(client),
      });
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ ok: false, code: 'unavailable' });
      expect(response.headers.has('Retry-After')).toBe(false);
    } finally {
      silence.mockRestore();
    }
  });

  it('unhealthy document request → throws the 503 the boundary renders', async () => {
    await client.sql`DELETE FROM admin_account`;
    const silence = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await expect(
        runMiddleware([storeHealthMiddleware], {
          request: new Request('http://x/'),
          context: contextFor(client),
        }),
      ).rejects.toMatchObject({ init: { status: 503 } });
    } finally {
      silence.mockRestore();
    }
  });
});

describe('unavailableNoStore', () => {
  it('marks a bare 503 private, no-store and leaves other responses alone', async () => {
    const wrapped = await runMiddleware(
      [unavailableNoStore],
      { request: new Request('http://x/'), context: contextFor(client) },
      () => new Response('x', { status: 503 }),
    );
    expect(wrapped.headers.get('Cache-Control')).toBe('private, no-store');
    const ok = await runMiddleware(
      [unavailableNoStore],
      { request: new Request('http://x/'), context: contextFor(client) },
      () => new Response('x', { status: 200 }),
    );
    expect(ok.headers.has('Cache-Control')).toBe(false);
    const already = await runMiddleware(
      [unavailableNoStore],
      { request: new Request('http://x/'), context: contextFor(client) },
      () => new Response('x', { status: 503, headers: { 'Cache-Control': 'no-cache' } }),
    );
    expect(already.headers.get('Cache-Control')).toBe('no-cache');
  });
});
