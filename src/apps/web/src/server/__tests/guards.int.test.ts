import type { DbClient } from '@tms/main-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  adminSession,
  seedContent,
  testClient,
  truncateAll,
} from '../../test-support/db.js';
import { contextFor, runMiddleware } from '../../test-support/middleware.js';
import { adminContext, getAdmin, passwordChangeSessionContext } from '../app-context.js';
import {
  isDocumentRequest,
  noStore,
  originCheck,
  requireAdmin,
  requireSessionAllowingPasswordChange,
} from '../guards.js';

let client: DbClient;

beforeAll(() => {
  client = testClient();
});

afterAll(async () => {
  await client.sql.end({ timeout: 5 });
});

beforeEach(async () => {
  await truncateAll(client);
  await seedContent(client);
});

const redirectTarget = (error: unknown): string | null =>
  error instanceof Response ? error.headers.get('Location') : null;

describe('requireAdmin (research R17; SC-005, FR-018d)', () => {
  it('unauthenticated document GET throws a redirect to sign-in', async () => {
    const run = runMiddleware([requireAdmin], {
      request: new Request('http://x/admin/book'),
      context: contextFor(client),
    });
    await expect(run).rejects.toSatisfy(
      (error) => redirectTarget(error) === '/admin/sign-in',
    );
  });

  it('unauthenticated .data GET throws the same redirect', async () => {
    const run = runMiddleware([requireAdmin], {
      request: new Request('http://x/admin/book.data'),
      context: contextFor(client),
    });
    await expect(run).rejects.toSatisfy(
      (error) => redirectTarget(error) === '/admin/sign-in',
    );
  });

  it('unauthenticated action gets a 401 that never redirects', async () => {
    const response = await runMiddleware([requireAdmin], {
      request: new Request('http://x/admin/book', { method: 'POST' }),
      context: contextFor(client),
    });
    expect(response.status).toBe(401);
    expect(response.headers.has('Location')).toBe(false);
    expect(await response.json()).toEqual({ sessionEnded: true });
  });

  it('a must_change_password session GET redirects to change-password', async () => {
    const session = await adminSession(client, { mustChangePassword: true });
    const run = runMiddleware([requireAdmin], {
      request: new Request('http://x/admin', { headers: { cookie: session.cookie } }),
      context: contextFor(client),
    });
    await expect(run).rejects.toSatisfy(
      (error) => redirectTarget(error) === '/admin/change-password',
    );
  });

  it('a must_change_password action gets 403, not a redirect (FR-018d)', async () => {
    const session = await adminSession(client, { mustChangePassword: true });
    const response = await runMiddleware([requireAdmin], {
      request: new Request('http://x/admin/book', {
        method: 'POST',
        headers: { cookie: session.cookie },
      }),
      context: contextFor(client),
    });
    expect(response.status).toBe(403);
  });

  it('a fully set-up session passes and lands in context for getAdmin', async () => {
    const session = await adminSession(client);
    const context = contextFor(client);
    const response = await runMiddleware(
      [requireAdmin],
      {
        request: new Request('http://x/admin', { headers: { cookie: session.cookie } }),
        context,
      },
      () => {
        const admin = getAdmin(context);
        return new Response(admin.accountId);
      },
    );
    expect(await response.text()).toBe(session.accountId);
    expect(context.get(adminContext).accountId).toBe(session.accountId);
  });

  it('an invalid token is an ended session: redirect for GETs', async () => {
    const run = runMiddleware([requireAdmin], {
      request: new Request('http://x/admin', {
        headers: { cookie: 'tms_session=forged-token' },
      }),
      context: contextFor(client),
    });
    await expect(run).rejects.toSatisfy(
      (error) => redirectTarget(error) === '/admin/sign-in',
    );
  });
});

describe('getAdmin without its middleware', () => {
  it('throws the explicit defense-in-depth error', () => {
    expect(() => getAdmin(contextFor(client))).toThrowError(/requireAdmin middleware/);
  });
});

describe('requireSessionAllowingPasswordChange (FR-018d)', () => {
  it('admits a must_change_password session and stores it in context', async () => {
    const session = await adminSession(client, { mustChangePassword: true });
    const context = contextFor(client);
    const response = await runMiddleware(
      [requireSessionAllowingPasswordChange],
      {
        request: new Request('http://x/admin/change-password', {
          headers: { cookie: session.cookie },
        }),
        context,
      },
      () => new Response(context.get(passwordChangeSessionContext).accountId),
    );
    expect(await response.text()).toBe(session.accountId);
  });

  it('still refuses no session at all', async () => {
    const run = runMiddleware([requireSessionAllowingPasswordChange], {
      request: new Request('http://x/admin/change-password'),
      context: contextFor(client),
    });
    await expect(run).rejects.toSatisfy(
      (error) => redirectTarget(error) === '/admin/sign-in',
    );
    const action = await runMiddleware([requireSessionAllowingPasswordChange], {
      request: new Request('http://x/admin/change-password', { method: 'POST' }),
      context: contextFor(client),
    });
    expect(action.status).toBe(401);
  });
});

describe('originCheck (contracts/http.md CSRF)', () => {
  const PUBLIC_ORIGIN = process.env.PUBLIC_ORIGIN ?? '';

  it('refuses a mutation with a missing Origin like a mismatched one', async () => {
    const cases: Record<string, string>[] = [{}, { origin: 'https://evil.example' }];
    for (const headers of cases) {
      const response = await runMiddleware([originCheck], {
        request: new Request('http://x/admin/book', { method: 'POST', headers }),
        context: contextFor(client),
      });
      expect(response.status).toBe(403);
      const body = await response.text();
      expect(body).toContain(`${PUBLIC_ORIGIN}/admin`);
    }
  });

  it('passes a mutation from the configured origin and every GET', async () => {
    const post = await runMiddleware(
      [originCheck],
      {
        request: new Request('http://x/admin/book', {
          method: 'POST',
          headers: { origin: PUBLIC_ORIGIN },
        }),
        context: contextFor(client),
      },
      () => new Response('ok'),
    );
    expect(await post.text()).toBe('ok');
    const get = await runMiddleware(
      [originCheck],
      { request: new Request('http://x/admin/book'), context: contextFor(client) },
      () => new Response('ok'),
    );
    expect(await get.text()).toBe('ok');
  });
});

// What a browser sends for a native <form method="post"> submission, and
// what React Router's single-fetch fetch() sends.
const DOCUMENT_POST = {
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'sec-fetch-dest': 'document',
  'sec-fetch-mode': 'navigate',
};
const SINGLE_FETCH_POST = {
  accept: '*/*',
  'sec-fetch-dest': 'empty',
  'sec-fetch-mode': 'cors',
};

const postWith = (headers: Record<string, string>): Request =>
  new Request('http://x/', { method: 'POST', headers });

const refusalFor = (
  guard: typeof requireAdmin,
  headers: Record<string, string>,
  cookie?: string,
): Promise<Response> =>
  runMiddleware([guard], {
    request: new Request('http://x/admin/accounts', {
      method: 'POST',
      headers: cookie === undefined ? headers : { ...headers, cookie },
    }),
    context: contextFor(client),
  });

describe('session-ended refusals by request kind (contracts/http.md)', () => {
  it('a native document POST gets a readable HTML page, not raw JSON', async () => {
    for (const guard of [requireAdmin, requireSessionAllowingPasswordChange]) {
      const response = await refusalFor(guard, DOCUMENT_POST);
      expect(response.status).toBe(401);
      expect(response.headers.get('Content-Type')).toContain('text/html');
      const body = await response.text();
      expect(body).toContain('Your session has ended');
      expect(body).toContain('href="/admin/sign-in"');
      expect(body).not.toContain('sessionEnded');
    }
  });

  it('without Sec-Fetch headers, Accept: text/html decides', async () => {
    const response = await refusalFor(requireAdmin, { accept: 'text/html' });
    expect(response.headers.get('Content-Type')).toContain('text/html');
  });

  it('a single-fetch POST keeps the JSON the client turns into inline data', async () => {
    const response = await refusalFor(requireAdmin, SINGLE_FETCH_POST);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ sessionEnded: true });
  });

  it('a must_change_password session gets a page pointing to change-password', async () => {
    const session = await adminSession(client, { mustChangePassword: true });
    const page = await refusalFor(requireAdmin, DOCUMENT_POST, session.cookie);
    expect(page.status).toBe(403);
    expect(await page.text()).toContain('href="/admin/change-password"');
    const json = await refusalFor(requireAdmin, SINGLE_FETCH_POST, session.cookie);
    expect(json.status).toBe(403);
    expect(await json.json()).toEqual({ sessionEnded: true });
  });

  it('isDocumentRequest reads Sec-Fetch-Dest first', () => {
    expect(
      isDocumentRequest(postWith({ 'sec-fetch-dest': 'empty', accept: 'text/html' })),
    ).toBe(false);
    expect(isDocumentRequest(postWith({ 'sec-fetch-dest': 'document' }))).toBe(true);
    expect(isDocumentRequest(postWith({}))).toBe(false);
  });
});

describe('noStore', () => {
  it('sets Cache-Control: private, no-store on the response', async () => {
    const response = await runMiddleware(
      [noStore],
      { request: new Request('http://x/admin'), context: contextFor(client) },
      () => new Response('ok'),
    );
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });
});
