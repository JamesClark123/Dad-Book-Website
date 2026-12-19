/**
 * Production server entry (T023a), bundled to `dist/main.js` beside the
 * framework's `dist/server/` build and the `dist/images-worker.js` child
 * entry. Creates the one image pool and database client, serves HTTP, and
 * drains gracefully on SIGTERM (shutdown.ts).
 */

// Rule VIII loader order: dotenv before env.ts parses process.env.
import 'dotenv/config';

import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ImagePool } from '@tms/images';
import { createClient } from '@tms/main-postgres';
import type { RouterContext, ServerBuild } from 'react-router';
import { env } from '../env.js';
import type { ServerContext } from './app-context.js';
import { createApp } from './app.js';
import { applyServerTimeouts } from './server-timeouts.js';
import { gracefulShutdown } from './shutdown.js';

const here = dirname(fileURLToPath(import.meta.url));

// Resolved at runtime relative to dist/main.js; the variable keeps both tsc
// and esbuild from trying to resolve the framework build at compile time.
const serverBuildPath = './server/index.js';
const build = (await import(serverBuildPath)) as ServerBuild;

// The vite server build's own context instance (see entry.server.tsx).
const { serverContext: buildServerContext } = build.entry.module as unknown as {
  serverContext: RouterContext<ServerContext>;
};

const client = createClient(env.DATABASE_URL);

const pool = new ImagePool({
  workerPath: join(here, 'images-worker.js'),
  tmpRoot: join(tmpdir(), 'tms-images', 'server'),
});

const app = createApp({
  build,
  client,
  pool,
  clientDir: join(here, 'client'),
  serverContextKey: buildServerContext,
  publicOrigin: env.PUBLIC_ORIGIN,
});

const server = app.listen(env.PORT, '0.0.0.0', () => {
  console.log(`@tms/web listening on ${env.PORT}`);
});
applyServerTimeouts(server);

// A backstop (every detached image job catches its own errors, T051).
process.on('unhandledRejection', (reason) => {
  console.error('unhandledRejection', reason);
});

let shuttingDown = false;
const shutdown = (): void => {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  void gracefulShutdown({ pool, server, client });
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
