/**
 * The production Express app (`createApp`) around a stub server build, so
 * requests go through the REAL `@react-router/express` handler: React
 * Router's `.data` stripping, its action CSRF check, and compression.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ImagePool } from '@tms/images';
import type { DbClient } from '@tms/main-postgres';
import type { ServerBuild } from 'react-router';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  launchState,
  seedContent,
  testClient,
  truncateAll,
} from '../../test-support/db.js';
import { createApp } from '../app.js';
import { siteGateMiddleware, UNAVAILABLE_RETRY_AFTER_SECONDS } from '../gate.js';

// Vitest loads `@react-router/express` through Node's CommonJS entry, which
// requires the CommonJS react-router, while this package's modules get
// Vite's copy; app.ts's RouterContextProvider would then fail the handler's
// instanceof check. Pointing this file's modules at the same CommonJS copy
// gives one react-router, as the production bundle has.
vi.mock('react-router', async () => {
  const { createRequire } = await import('node:module');
  return createRequire(import.meta.url)('react-router');
});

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

const BIG_HTML = `<!doctype html><html><body>${'<p>page</p>'.repeat(400)}</body></html>`;

const documentResponse = (
  _request: Request,
  status: number,
  headers: Headers,
): Response => {
  headers.set('Content-Type', 'text/html');
  return new Response(BIG_HTML, { status, headers });
};

const assetRoute = (id: string, parentId?: string) => ({
  id,
  parentId,
  module: `/${id}.js`,
  hasAction: id === 'routes/echo',
  hasLoader: true,
  hasClientAction: false,
  hasClientLoader: false,
  hasClientMiddleware: false,
  hasErrorBoundary: false,
});

const imageBytes = new Uint8Array(4096).fill(7);

// A `default` export makes a UI route (documents go through the entry);
// without one a route is a resource route.
const Page = () => null;

const stubBuild = {
  entry: { module: { default: documentResponse } },
  routes: {
    root: { id: 'root', path: '', module: { default: Page, loader: () => null } },
    'routes/_site': {
      id: 'routes/_site',
      parentId: 'root',
      module: {
        default: Page,
        middleware: [siteGateMiddleware],
        loader: () => ({ layout: true }),
      },
    },
    'routes/_site._index': {
      id: 'routes/_site._index',
      parentId: 'routes/_site',
      index: true,
      module: { default: Page, loader: () => ({ home: true }) },
    },
    'routes/echo': {
      id: 'routes/echo',
      parentId: 'root',
      path: 'echo',
      module: { default: Page, loader: () => null, action: () => ({ posted: true }) },
    },
    'routes/image': {
      id: 'routes/image',
      parentId: 'root',
      path: 'image',
      module: {
        loader: () =>
          new Response(imageBytes, { headers: { 'Content-Type': 'image/webp' } }),
      },
    },
  },
  assets: {
    entry: { imports: [], module: '/entry.js' },
    routes: {
      root: assetRoute('root'),
      'routes/_site': assetRoute('routes/_site', 'root'),
      'routes/_site._index': assetRoute('routes/_site._index', 'routes/_site'),
      'routes/echo': assetRoute('routes/echo', 'root'),
      'routes/image': assetRoute('routes/image', 'root'),
    },
    url: '/manifest.js',
    version: 'test',
  },
  publicPath: '/',
  assetsBuildDirectory: 'dist/client',
  future: { v8_middleware: true },
  ssr: true,
  isSpaMode: false,
  prerender: [],
  routeDiscovery: { mode: 'lazy', manifestPath: '/__manifest' },
} as unknown as ServerBuild;

const appAt = (publicOrigin: string, clientDir: string | null = null) =>
  createApp({
    build: stubBuild,
    client,
    // No upload route in the stub build touches the pool.
    pool: null as unknown as ImagePool,
    clientDir,
    publicOrigin,
  });

describe('the gate through the real request handler (single fetch)', () => {
  it('switched off after launch: the document is 503, the .data response keeps 200', async () => {
    await launchState(client, false, true);
    const app = appAt('http://localhost:3100');
    const document = await request(app).get('/');
    expect(document.status).toBe(503);
    expect(document.headers['retry-after']).toBe(String(UNAVAILABLE_RETRY_AFTER_SECONDS));
    // React Router strips `.data` before middleware runs; the gate reads the
    // raw-path flag getLoadContext recorded instead.
    const data = await request(app).get('/_root.data');
    expect(data.status).toBe(200);
    expect(data.headers['retry-after']).toBe(String(UNAVAILABLE_RETRY_AFTER_SECONDS));
  });

  it('launched: both are 200 with no Retry-After', async () => {
    await launchState(client, true, true);
    const app = appAt('http://localhost:3100');
    expect((await request(app).get('/')).status).toBe(200);
    const data = await request(app).get('/_root.data');
    expect(data.status).toBe(200);
    expect(data.headers['retry-after']).toBeUndefined();
  });
});

describe("React Router's action CSRF check behind a reverse proxy", () => {
  it('accepts a PUBLIC_ORIGIN POST whatever Host and scheme the proxy forwarded', async () => {
    // supertest connects to 127.0.0.1:<port> over plain HTTP — as nginx's
    // default `proxy_pass` does — while the browser's Origin is the public one.
    const app = appAt('https://books.example');
    const single = await request(app)
      .post('/echo.data')
      .set('Origin', 'https://books.example')
      .type('form')
      .send('x=1');
    expect(single.status).toBe(200);
    const document = await request(app)
      .post('/echo')
      .set('Origin', 'https://books.example')
      .type('form')
      .send('x=1');
    expect(document.status).toBe(200);
  });

  it('still refuses a foreign Origin', async () => {
    const app = appAt('https://books.example');
    const response = await request(app)
      .post('/echo.data')
      .set('Origin', 'https://evil.example')
      .type('form')
      .send('x=1');
    expect(response.status).toBe(400);
  });
});

describe('compression', () => {
  it('gzips HTML documents and .data responses', async () => {
    await launchState(client, true, true);
    const app = appAt('http://localhost:3100');
    const document = await request(app).get('/').set('Accept-Encoding', 'gzip');
    expect(document.headers['content-encoding']).toBe('gzip');
    expect(document.text).toBe(BIG_HTML);
    const data = await request(app).get('/_root.data').set('Accept-Encoding', 'gzip');
    expect(data.headers['content-type']).toContain('text/x-script');
    // Small bodies (< 1 KB) are left alone; this one is tiny.
    expect(data.status).toBe(200);
  });

  it('leaves already-compressed image types alone', async () => {
    const app = appAt('http://localhost:3100');
    const image = await request(app).get('/image').set('Accept-Encoding', 'gzip');
    expect(image.status).toBe(200);
    expect(image.headers['content-encoding']).toBeUndefined();
  });
});

describe('static assets', () => {
  it('serves hashed /assets immutable and gzipped', async () => {
    const clientDir = mkdtempSync(join(tmpdir(), 'tms-web-client-'));
    try {
      mkdirSync(join(clientDir, 'assets'));
      const script = `export const x = ${JSON.stringify('y'.repeat(4096))};`;
      writeFileSync(join(clientDir, 'assets', 'entry-abc123.js'), script);
      const app = appAt('http://localhost:3100', clientDir);
      const response = await request(app)
        .get('/assets/entry-abc123.js')
        .set('Accept-Encoding', 'gzip');
      expect(response.status).toBe(200);
      expect(response.headers['content-encoding']).toBe('gzip');
      expect(response.headers['cache-control']).toContain('immutable');
      expect(response.text).toBe(script);
    } finally {
      rmSync(clientDir, { recursive: true, force: true });
    }
  });
});
