import type { DbClient } from '@tms/main-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  adminSession,
  launchState,
  seedContent,
  testClient,
  truncateAll,
} from '../../test-support/db.js';
import { contextFor, runMiddleware } from '../../test-support/middleware.js';
import {
  applyGateHeaders,
  getFullViewGrant,
  getGate,
  siteGateMiddleware,
  UNAVAILABLE_RETRY_AFTER_SECONDS,
} from '../gate.js';
import { readHoldingView, readSiteChrome } from '../public-content.js';
import { readSingletons, requestSingletons } from '../request-singletons.js';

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

const runGate = async (
  options: { cookie?: string; url?: string } = {},
): Promise<{ response: Response; context: ReturnType<typeof contextFor> }> => {
  const context = contextFor(client);
  const response = await runMiddleware(
    [siteGateMiddleware],
    {
      request: new Request(options.url ?? 'http://x/', {
        headers: options.cookie === undefined ? {} : { cookie: options.cookie },
      }),
      context,
    },
    () => new Response('page', { status: 200 }),
  );
  return { response, context };
};

describe('the launch/session gate (FR-011c, FR-014a)', () => {
  it('pre-first-launch visitor: holding, 200, noindex header, no-cache', async () => {
    const { response, context } = await runGate();
    expect(getGate(context).decision).toBe('holding');
    expect(getFullViewGrant(context)).toBeNull();
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(response.headers.get('Cache-Control')).toBe('no-cache');
  });

  it('switched off after launch: unavailable, 503 + Retry-After, NO noindex', async () => {
    await launchState(client, false, true);
    const { response, context } = await runGate();
    expect(getGate(context).decision).toBe('unavailable');
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe(
      String(UNAVAILABLE_RETRY_AFTER_SECONDS),
    );
    expect(response.headers.has('X-Robots-Tag')).toBe(false);
  });

  it('launched visitor: full view, grant issued, anonymous no-cache', async () => {
    await launchState(client, true, true);
    const { response, context } = await runGate();
    expect(getGate(context).decision).toBe('full');
    expect(getFullViewGrant(context)).not.toBeNull();
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-cache');
  });

  it('a signed-in admin sees full pages pre-launch, with private no-store', async () => {
    const session = await adminSession(client);
    const { response, context } = await runGate({ cookie: session.cookie });
    expect(getGate(context).decision).toBe('full');
    expect(getFullViewGrant(context)).not.toBeNull();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('a must_change_password session is a visitor on public routes (FR-018d)', async () => {
    const session = await adminSession(client, { mustChangePassword: true });
    const { context } = await runGate({ cookie: session.cookie });
    expect(getGate(context).decision).toBe('holding');
  });

  it('primes the singletons once and shares them with the loaders', async () => {
    await launchState(client, true, true);
    const { context } = await runGate();
    await client.sql`UPDATE author_profile SET name = 'Changed later' WHERE id = 1`;
    // The loaders see the gate's read, not a second query.
    const shared = await requestSingletons(context, client.db);
    expect(shared.settings.launched).toBe(true);
    expect(shared.profile.name).toBeNull();
    // Without a gate run, a fresh read.
    const fresh = await requestSingletons(contextFor(client), client.db);
    expect(fresh.profile.name).toBe('Changed later');
  });
});

describe('grant accessors', () => {
  it('getFullViewGrant is null when the gate never ran', () => {
    expect(getFullViewGrant(contextFor(client))).toBeNull();
  });

  it('applyGateHeaders leaves a non-200 document status alone for unavailable', () => {
    const response = applyGateHeaders(
      new Response('err', { status: 500 }),
      { decision: 'unavailable', preFirstLaunch: false, adminRendered: false },
      false,
    );
    expect(response.status).toBe(500);
    expect(response.headers.get('Retry-After')).toBe(
      String(UNAVAILABLE_RETRY_AFTER_SECONDS),
    );
  });
});

describe('public-content readers (FR-014a)', () => {
  it('readHoldingView returns exactly the author name, whitespace-empty as null', async () => {
    const holding = async () => readHoldingView(await readSingletons(client.db));
    expect(await holding()).toEqual({ authorName: null });
    await client.sql`UPDATE author_profile SET name = '  ' WHERE id = 1`;
    expect(await holding()).toEqual({ authorName: null });
    await client.sql`UPDATE author_profile SET name = ' Jane Author ' WHERE id = 1`;
    expect(await holding()).toEqual({ authorName: 'Jane Author' });
  });

  it('readSiteChrome needs the grant and reads the chrome fields', async () => {
    await launchState(client, true, true);
    await client.sql`UPDATE author_profile SET name = 'Jane Author' WHERE id = 1`;
    await client.sql`UPDATE book SET retailer_links = '[{"name":"Shop","url":"https://shop.example"}]' WHERE id = 1`;
    await client.sql`UPDATE site_settings SET contact_email = 'hi@example.com',
      social_links = '[{"platform":"instagram","url":"https://instagram.com/jane"}]',
      newsletter_url = 'https://news.example', copyright_line = '© Jane' WHERE id = 1`;
    const { context } = await runGate();
    const grant = getFullViewGrant(context);
    expect(grant).not.toBeNull();
    if (grant === null) {
      return;
    }
    const chrome = await readSiteChrome(grant, {
      db: client.db,
      singletons: await requestSingletons(context, client.db),
      adminPreview: false,
    });
    expect(chrome).toEqual({
      authorName: 'Jane Author',
      hasRetailerLinks: true,
      logo: null,
      copyrightLine: '© Jane',
      contactEmail: 'hi@example.com',
      socialLinks: [{ platform: 'instagram', url: 'https://instagram.com/jane' }],
      newsletterUrl: 'https://news.example',
    });
  });
});
