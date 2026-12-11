import { randomUUID } from 'node:crypto';
import {
  createClient,
  type DbClient,
  insertProcessingPhoto,
  storeReadyPhoto,
} from '@tms/main-postgres';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  readyCoverPhoto,
  seedContent,
  testClient,
  truncateAll,
} from '../../test-support/db.js';
import { contextFor } from '../../test-support/middleware.js';
import { loader as faviconLoader } from '../[favicon.ico].js';
import { loader as robotsLoader } from '../[robots.txt].js';
import { loader as healthzLoader } from '../healthz.js';
import { loader as imagesLoader } from '../images.$photoId.$file.js';
import HomeRoute, { loader as homeLoader, meta as homeMeta } from '../_site._index.js';
import { loader as aboutLoader, meta as aboutMeta } from '../_site.about.js';
import SiteLayout, {
  ErrorBoundary,
  loader as siteLoader,
  shouldRevalidate,
} from '../_site.js';
import { gateContext } from '../../server/app-context.js';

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

type LoaderArgs<T> = Parameters<Extract<T, (...args: never[]) => unknown>>[0];

const argsFor = (context: ReturnType<typeof contextFor>, url = 'http://x/'): unknown => ({
  request: new Request(url),
  context,
  params: {},
  url: new URL(url),
  pattern: '',
});

describe('/healthz (contracts/http.md)', () => {
  it('is 200 ok when the DB is reachable and migrations are applied', async () => {
    const response = await healthzLoader(
      argsFor(contextFor(client)) as LoaderArgs<typeof healthzLoader>,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('ok');
  });

  it('is 200 even with zero admin accounts (the FR-018f 503 is intended)', async () => {
    await client.sql`DELETE FROM admin_account`;
    const response = await healthzLoader(
      argsFor(contextFor(client)) as LoaderArgs<typeof healthzLoader>,
    );
    expect(response.status).toBe(200);
  });

  it('is 503 when migrations are missing, and when the DB is unreachable', async () => {
    await client.sql.unsafe('DROP DATABASE IF EXISTS tms_bare');
    await client.sql.unsafe('CREATE DATABASE tms_bare');
    const bareUrl = (process.env.DATABASE_URL ?? '').replace(/\/[^/]+$/, '/tms_bare');
    const bare = createClient(bareUrl, { max: 1 });
    // An empty tracking table: migrationsApplied returns false without throwing.
    await bare.sql.unsafe(
      'CREATE TABLE IF NOT EXISTS _migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const broken = createClient(
      'postgres://nobody:nothing@127.0.0.1:1/absent?connect_timeout=1',
      { max: 1 },
    );
    try {
      const missing = await healthzLoader(
        argsFor(contextFor(bare)) as LoaderArgs<typeof healthzLoader>,
      );
      expect(missing.status).toBe(503);
      const unreachable = await healthzLoader(
        argsFor(contextFor(broken)) as LoaderArgs<typeof healthzLoader>,
      );
      expect(unreachable.status).toBe(503);
    } finally {
      await bare.sql.end({ timeout: 1 });
      await broken.sql.end({ timeout: 1 });
    }
  });
});

describe('/robots.txt', () => {
  it('always allows crawling (FR-011c)', async () => {
    const response = robotsLoader();
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('Allow: /');
  });
});

describe('/favicon.ico', () => {
  it('serves the bundled default PNG when no site icon is configured', async () => {
    const response = await faviconLoader(
      argsFor(contextFor(client)) as LoaderArgs<typeof faviconLoader>,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/png');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600');
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('serves the configured icon variant like a public variant', async () => {
    const photoId = randomUUID();
    await insertProcessingPhoto(client.db, {
      id: photoId,
      contentType: 'image/x-icon',
      sizeBytes: 100,
    });
    const iconBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    await storeReadyPhoto(client.db, {
      photoId,
      width: null,
      height: null,
      versions: [
        {
          variant: 'icon',
          contentType: 'image/png',
          width: 64,
          height: 64,
          contentHash: 'deadbeef',
          isPublic: true,
          bytes: () => Promise.resolve(iconBytes),
        },
      ],
    });
    await client.sql`UPDATE site_settings SET site_icon_photo_id = ${photoId} WHERE id = 1`;
    const response = await faviconLoader(
      argsFor(contextFor(client)) as LoaderArgs<typeof faviconLoader>,
    );
    // The URL is fixed, so it revalidates hourly — an immutable year would
    // pin a replaced icon in browsers.
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=3600');
    expect(response.headers.get('ETag')).toBe('"deadbeef"');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(iconBytes);
  });

  it('falls back to the default when the configured photo has no icon variant', async () => {
    const photoId = randomUUID();
    await insertProcessingPhoto(client.db, {
      id: photoId,
      contentType: 'image/jpeg',
      sizeBytes: 100,
    });
    await client.sql`UPDATE photo SET status = 'ready' WHERE id = ${photoId}`;
    await client.sql`UPDATE site_settings SET site_icon_photo_id = ${photoId} WHERE id = 1`;
    const response = await faviconLoader(
      argsFor(contextFor(client)) as LoaderArgs<typeof faviconLoader>,
    );
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600');
  });
});

const gated = (
  decision: 'holding' | 'unavailable' | 'full',
  adminRendered = false,
): ReturnType<typeof contextFor> => {
  const context = contextFor(client);
  context.set(gateContext, {
    decision,
    preFirstLaunch: decision === 'holding',
    adminRendered,
  });
  return context;
};

describe('_site layout (T025)', () => {
  it('gated loader returns exactly { decision, authorName }', async () => {
    await client.sql`UPDATE author_profile SET name = 'Jane' WHERE id = 1`;
    const data = await siteLoader(
      argsFor(gated('holding')) as LoaderArgs<typeof siteLoader>,
    );
    expect(data).toEqual({ decision: 'holding', authorName: 'Jane' });
  });

  it('full loader returns { decision, chrome } and nothing gated', async () => {
    const data = await siteLoader(
      argsFor(gated('full')) as LoaderArgs<typeof siteLoader>,
    );
    expect(data.decision).toBe('full');
    expect('chrome' in data && data.chrome).toBeTruthy();
    expect('authorName' in data).toBe(false);
    // The footer year is computed once, here on the server.
    expect('year' in data && data.year).toBe(new Date().getFullYear());
  });

  it('always revalidates so client navigations re-evaluate the gate', () => {
    expect(shouldRevalidate()).toBe(true);
  });

  it('renders the holding page for gated decisions and the error page in the boundary', () => {
    const holding = renderToStaticMarkup(
      createElement(
        SiteLayout as never,
        {
          loaderData: { decision: 'holding', authorName: 'Jane' },
        } as never,
      ),
    );
    expect(holding).toContain('coming soon');
    const unavailable = renderToStaticMarkup(
      createElement(
        SiteLayout as never,
        {
          loaderData: { decision: 'unavailable', authorName: null },
        } as never,
      ),
    );
    expect(unavailable).toContain('temporarily unavailable');
    const boundary = renderToStaticMarkup(createElement(ErrorBoundary));
    expect(boundary).toContain('temporarily unavailable');
  });
});

describe('_site._index — Home (T031, US1)', () => {
  it('returns { gated: true } and nothing else without the grant (FR-014a)', async () => {
    const data = await homeLoader(
      argsFor(gated('holding')) as LoaderArgs<typeof homeLoader>,
    );
    expect(data).toEqual({ gated: true });
  });

  it('reads the hero + FR-011b fallback meta with the grant', async () => {
    await client.sql`UPDATE book SET title = 'The Lighthouse Letters',
      subtitle = 'A novel', blurb = 'Letters from a keeper.',
      retailer_links = '[{"name":"Bookshop","url":"https://shop.example"}]'
      WHERE id = 1`;
    const coverId = await readyCoverPhoto(client, 'Cover art');
    await client.sql`UPDATE book SET cover_photo_id = ${coverId} WHERE id = 1`;
    const data = await homeLoader(
      argsFor(gated('full')) as LoaderArgs<typeof homeLoader>,
    );
    if (data.gated) {
      throw new Error('expected a full home view');
    }
    expect(data.home.title).toBe('The Lighthouse Letters');
    expect(data.home.retailerLinks).toHaveLength(1);
    expect(data.home.cover?.src).toBe(`/images/${coverId}/jpeg1440-abcd1440.jpg`);
    expect(data.home.cover?.srcSet).toContain(
      `/images/${coverId}/w320-abcd0320.webp 320w`,
    );
    expect(data.home.cover?.alt).toBe('Cover art');
    // FR-011b fallbacks: admin values unset → book title / blurb / cover share.
    expect(data.home.meta.title).toBe('The Lighthouse Letters');
    expect(data.home.meta.description).toBe('Letters from a keeper.');
    expect(data.home.meta.shareImage?.url).toBe(
      `${process.env.PUBLIC_ORIGIN}/images/${coverId}/share-abcd5a4e.jpg`,
    );
    // Admin-set values win when present.
    await client.sql`UPDATE site_settings SET home_title = 'My book',
      home_share_description = 'Buy it' WHERE id = 1`;
    const admin = await homeLoader(
      argsFor(gated('full')) as LoaderArgs<typeof homeLoader>,
    );
    if (admin.gated) {
      throw new Error('expected a full home view');
    }
    expect(admin.home.meta).toMatchObject({ title: 'My book', description: 'Buy it' });
  });

  it('meta: gated head has the holding title, noindex and NO og tags', () => {
    const metaFn = homeMeta as (args: {
      matches: unknown;
      data: unknown;
    }) => Record<string, string>[];
    const gatedHead = metaFn({
      matches: [{ id: 'routes/_site', data: { decision: 'holding', authorName: null } }],
      data: { gated: true },
    });
    expect(gatedHead[0]).toEqual({ title: 'Coming soon' });
    expect(gatedHead).toContainEqual({ name: 'robots', content: 'noindex' });
    expect(JSON.stringify(gatedHead)).not.toContain('og:');
  });

  it('meta: full head carries title/description/OG/Twitter and the cover preload', () => {
    const metaFn = homeMeta as (args: {
      matches: unknown;
      data: unknown;
    }) => Record<string, string>[];
    const home = {
      title: 'Book',
      subtitle: null,
      blurb: 'Blurb',
      retailerLinks: [],
      author: { name: null, headshot: null, shortBioHtml: null },
      cover: {
        src: '/images/p/jpeg1440-h.jpg',
        srcSet: '/images/p/w320-h.webp 320w',
        sizes: '85vw',
        width: 1440,
        height: 2160,
        alt: 'Cover',
      },
      meta: {
        title: 'Book',
        description: 'Blurb',
        shareImage: {
          url: 'http://localhost:3100/images/p/share-h.jpg',
          width: 1200,
          height: 630,
        },
      },
    };
    const head = metaFn({
      matches: [{ id: 'routes/_site', data: { decision: 'full', chrome: {} } }],
      data: { gated: false, home },
    });
    expect(head).toContainEqual({ title: 'Book' });
    expect(head).toContainEqual({ property: 'og:title', content: 'Book' });
    expect(head).toContainEqual({
      property: 'og:image',
      content: home.meta.shareImage.url,
    });
    expect(head).toContainEqual({ name: 'twitter:card', content: 'summary_large_image' });
    const preload = head.find((entry) => entry.rel === 'preload');
    expect(preload).toMatchObject({
      tagName: 'link',
      as: 'image',
      imageSrcSet: home.cover.srcSet,
    });
    // Without a share image the twitter card degrades to summary.
    const bare = metaFn({
      matches: [{ id: 'routes/_site', data: { decision: 'full', chrome: {} } }],
      data: {
        gated: false,
        home: { ...home, cover: null, meta: { ...home.meta, shareImage: null } },
      },
    });
    expect(bare).toContainEqual({ name: 'twitter:card', content: 'summary' });
    expect(bare.find((entry) => entry.rel === 'preload')).toBeUndefined();
  });

  it('renders nothing gated and the hero when full (FR-002a: no empty buy area)', () => {
    expect(
      renderToStaticMarkup(
        createElement(HomeRoute as never, { loaderData: { gated: true } } as never),
      ),
    ).toBe('');
    const home = {
      title: 'Book',
      subtitle: 'A novel',
      blurb: 'Blurb',
      retailerLinks: [{ name: 'Bookshop', url: 'https://shop.example' }],
      cover: null,
      author: { name: null, headshot: null, shortBioHtml: null },
      meta: { title: 'Book', description: null, shareImage: null },
    };
    const html = renderToStaticMarkup(
      createElement(
        HomeRoute as never,
        {
          loaderData: { gated: false, home },
        } as never,
      ),
    );
    expect(html).toContain('Book');
    expect(html).toContain('https://shop.example');
    expect(html).toContain('opens in a new tab');
    expect(html).toContain('id="buy"');
    const noLinks = renderToStaticMarkup(
      createElement(
        HomeRoute as never,
        {
          loaderData: { gated: false, home: { ...home, retailerLinks: [] } },
        } as never,
      ),
    );
    expect(noLinks).not.toContain('id="buy"');
  });
});

describe('/images/:photoId/:variant-:hash.:ext (T029; FR-011a, FR-014a)', () => {
  const imageArgs = (photoId: string, file: string) =>
    ({
      request: new Request(`http://x/images/${photoId}/${file}`),
      context: contextFor(client),
      params: { photoId, file },
      url: new URL(`http://x/images/${photoId}/${file}`),
      pattern: '/images/:photoId/:file',
    }) as unknown as LoaderArgs<typeof imagesLoader>;

  it('serves a public variant by content hash with the private immutable header', async () => {
    await client.sql`UPDATE site_settings SET launched = true, launched_once = true WHERE id = 1`;
    const photoId = await readyCoverPhoto(client, 'Cover');
    await client.sql`UPDATE book SET cover_photo_id = ${photoId} WHERE id = 1`;
    const response = await imagesLoader(imageArgs(photoId, 'w320-abcd0320.webp'));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(
      'private, max-age=31536000, immutable',
    );
    expect(response.headers.get('Content-Type')).toBe('image/webp');
  });

  it('refuses original, stale hashes, bad shapes, and unknown variants with no-store 404s', async () => {
    await client.sql`UPDATE site_settings SET launched = true, launched_once = true WHERE id = 1`;
    const photoId = await readyCoverPhoto(client, 'Cover');
    await client.sql`UPDATE book SET cover_photo_id = ${photoId} WHERE id = 1`;
    for (const file of [
      'original-abcd0000.jpg', // FR-011a: never the original
      'w320-deadbeef.webp', // stale hash: a replaced variant must miss
      'not-a-file', // bad shape
      'w9999-abcd0320.webp', // unknown variant
    ]) {
      const response = await imagesLoader(imageArgs(photoId, file));
      expect(response.status).toBe(404);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  it('refuses unreferenced and unlaunched photos per request (FR-014a)', async () => {
    const photoId = await readyCoverPhoto(client, 'Cover');
    // Not launched, not the site icon → refused even though referenced.
    await client.sql`UPDATE book SET cover_photo_id = ${photoId} WHERE id = 1`;
    const gatedResponse = await imagesLoader(imageArgs(photoId, 'w320-abcd0320.webp'));
    expect(gatedResponse.status).toBe(404);
    // Launched but referenced by nothing → refused.
    await client.sql`UPDATE book SET cover_photo_id = NULL WHERE id = 1`;
    await client.sql`UPDATE site_settings SET launched = true, launched_once = true WHERE id = 1`;
    const orphanResponse = await imagesLoader(imageArgs(photoId, 'w320-abcd0320.webp'));
    expect(orphanResponse.status).toBe(404);
    // Unlaunched, the site icon's other rungs stay private: only its `icon`
    // variant is public before launch (contracts/http.md).
    await client.sql`UPDATE site_settings SET launched = false, site_icon_photo_id = ${photoId} WHERE id = 1`;
    const rungResponse = await imagesLoader(imageArgs(photoId, 'w320-abcd0320.webp'));
    expect(rungResponse.status).toBe(404);
  });

  it("before launch serves the site icon's `icon` variant and nothing else of it", async () => {
    const photoId = await readyCoverPhoto(client, 'Icon');
    await client.sql`INSERT INTO photo_version (photo_id, variant, content_type, width, height, content_hash, is_public)
      VALUES (${photoId}, 'icon', 'image/png', 64, 64, 'abc1c0', true)`;
    await client.sql`INSERT INTO photo_blob (photo_id, variant, bytes)
      VALUES (${photoId}, 'icon', ${Buffer.from('icon-bytes')})`;
    await client.sql`UPDATE site_settings SET site_icon_photo_id = ${photoId} WHERE id = 1`;
    expect((await imagesLoader(imageArgs(photoId, 'icon-abc1c0.png'))).status).toBe(200);
    for (const file of ['jpeg1440-abcd1440.jpg', 'share-abcd5a4e.jpg']) {
      expect((await imagesLoader(imageArgs(photoId, file))).status).toBe(404);
    }
  });

  it('sends Content-Length and a strong ETag, and answers If-None-Match with a 304', async () => {
    await client.sql`UPDATE site_settings SET launched = true, launched_once = true WHERE id = 1`;
    const photoId = await readyCoverPhoto(client, 'Cover');
    await client.sql`UPDATE book SET cover_photo_id = ${photoId} WHERE id = 1`;
    const hit = await imagesLoader(imageArgs(photoId, 'w320-abcd0320.webp'));
    expect(hit.headers.get('ETag')).toBe('"abcd0320"');
    expect(hit.headers.get('Content-Length')).toBe(String('bytes-w320'.length));
    expect(await hit.text()).toBe('bytes-w320');
    const revalidate = (ifNoneMatch: string) =>
      imagesLoader({
        ...imageArgs(photoId, 'w320-abcd0320.webp'),
        request: new Request(`http://x/images/${photoId}/w320-abcd0320.webp`, {
          headers: { 'If-None-Match': ifNoneMatch },
        }),
      });
    for (const tag of ['"abcd0320"', 'W/"abcd0320"', '"other", "abcd0320"', '*']) {
      const notModified = await revalidate(tag);
      expect(notModified.status).toBe(304);
      expect(notModified.headers.get('ETag')).toBe('"abcd0320"');
      expect(notModified.headers.get('Cache-Control')).toBe(
        'private, max-age=31536000, immutable',
      );
      expect(notModified.body).toBeNull();
    }
    expect((await revalidate('"stale"')).status).toBe(200);
  });

  it('never serves a non-public row, even under a public variant name', async () => {
    await client.sql`UPDATE site_settings SET launched = true, launched_once = true WHERE id = 1`;
    const photoId = await readyCoverPhoto(client, 'Cover');
    await client.sql`UPDATE book SET cover_photo_id = ${photoId} WHERE id = 1`;
    await client.sql`UPDATE photo_version SET is_public = false WHERE photo_id = ${photoId} AND variant = 'w320'`;
    expect((await imagesLoader(imageArgs(photoId, 'w320-abcd0320.webp'))).status).toBe(
      404,
    );
  });
});

describe('admin preview images (T052; FR-014a)', () => {
  it('an unlaunched admin-rendered Home swaps invisible photos to the admin route', async () => {
    await client.sql`UPDATE book SET title = 'T' WHERE id = 1`;
    const coverId = await readyCoverPhoto(client, 'Cover');
    await client.sql`UPDATE book SET cover_photo_id = ${coverId} WHERE id = 1`;
    const context = contextFor(client);
    context.set(gateContext, {
      decision: 'full',
      preFirstLaunch: true,
      adminRendered: true,
    });
    const data = await homeLoader(argsFor(context) as LoaderArgs<typeof homeLoader>);
    if (data.gated) {
      throw new Error('expected a full view');
    }
    expect(data.adminPreview).toBe(true);
    expect(data.home.cover?.src).toContain('/admin/photos/');
    // Launched, the same read serves public addresses again.
    await client.sql`UPDATE site_settings SET launched = true, launched_once = true WHERE id = 1`;
    const launched = await homeLoader(argsFor(context) as LoaderArgs<typeof homeLoader>);
    if (launched.gated) {
      throw new Error('expected a full view');
    }
    expect(launched.home.cover?.src).toContain('/images/');
  });

  it('the About meta carries description + share image when present', async () => {
    await client.sql`UPDATE site_settings SET launched = true, launched_once = true WHERE id = 1`;
    await client.sql`UPDATE author_profile SET name = 'Jane',
      short_bio = '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Sea."}]}]}'::jsonb
      WHERE id = 1`;
    const headshotId = await readyCoverPhoto(client, 'Headshot');
    await client.sql`UPDATE author_profile SET headshot_photo_id = ${headshotId} WHERE id = 1`;
    const data = await aboutLoader(
      argsFor(gated('full')) as LoaderArgs<typeof aboutLoader>,
    );
    if (data.gated) {
      throw new Error('expected a full view');
    }
    expect(data.about.meta.description).toBe('Sea.');
    expect(data.about.meta.shareImage?.url).toContain('/share-');
    const metaFn = aboutMeta as (args: {
      matches: unknown;
      data: unknown;
    }) => Record<string, string>[];
    const head = metaFn({
      matches: [{ id: 'routes/_site', data: { decision: 'full', chrome: {} } }],
      data,
    });
    expect(head).toContainEqual({ name: 'description', content: 'Sea.' });
    expect(head).toContainEqual({ name: 'twitter:card', content: 'summary_large_image' });
  });
});

describe('meta fallbacks with no data at all', () => {
  it('home and about meta return the gated head when data is undefined', () => {
    const homeFn = homeMeta as (args: { matches: unknown; data: unknown }) => unknown[];
    const aboutFn = aboutMeta as (args: { matches: unknown; data: unknown }) => unknown[];
    for (const fn of [homeFn, aboutFn]) {
      const head = fn({
        matches: [
          { id: 'routes/_site', data: { decision: 'holding', authorName: null } },
        ],
        data: undefined,
      });
      expect(JSON.stringify(head)).toContain('Coming soon');
    }
  });
});

describe('the full _site layout renders the chrome around its child', () => {
  it('header and footer wrap the outlet (T042)', async () => {
    const { createRoutesStub } = await import('react-router');
    const chrome = {
      authorName: 'Jane Author',
      hasRetailerLinks: true,
      logo: null,
      copyrightLine: null,
      contactEmail: null,
      socialLinks: [],
      newsletterUrl: null,
    };
    const Stub = createRoutesStub([
      {
        path: '/',
        Component: () =>
          createElement(
            SiteLayout as unknown as (props: unknown) => ReturnType<typeof createElement>,
            { loaderData: { decision: 'full', chrome, year: 2031 } } as never,
          ),
      },
    ]);
    const { renderToString } = await import('react-dom/server');
    const html = renderToString(createElement(Stub, { initialEntries: ['/'] }));
    expect(html).toContain('<header');
    expect(html).toContain('<footer');
    expect(html).toContain('Jane Author');
    expect(html).toContain('Buy the Book');
    expect(html).toContain('© 2031 Jane Author');
  });
});
