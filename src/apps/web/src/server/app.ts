/**
 * The Express app factory (T023a; research R17), separated from `main.ts`
 * so tests can build the exact production app around a stub server build.
 * Order matters: security headers on EVERY response first, then the body
 * caps (before anything can buffer a request), then compression, then
 * static assets, then React Router. React Router sees every request at the
 * canonical `PUBLIC_ORIGIN`, whatever `Host` a reverse proxy forwarded.
 */

import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { createRequestHandler } from '@react-router/express';
import type { ImagePool } from '@tms/images';
import type { DbClient } from '@tms/main-postgres';
import compression from 'compression';
import express, {
  type Express,
  type NextFunction,
  type Request as ExpressRequest,
  type Response,
} from 'express';
import {
  RouterContextProvider,
  type RouterContext,
  type ServerBuild,
} from 'react-router';
import { type ServerContext, serverContext } from './app-context.js';
import { bodyLimitMiddleware } from './request-limits.js';

/** `nosniff` and friends on EVERY response — documents, `.data`, images,
 * static assets, 413s. The CSP (documents only) lives in entry.server. */
export const securityHeaders = (
  _req: ExpressRequest,
  res: Response,
  next: NextFunction,
): void => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
};

/**
 * The app has one canonical origin (`PUBLIC_ORIGIN`), and React Router's
 * own action CSRF check compares the `Origin` header with the origin of
 * `request.url` — which `@react-router/express` builds from `Host` and the
 * socket's scheme. Behind a proxy that forwards neither (nginx's default
 * `Host` is the upstream address; TLS ends at the proxy) every POST would
 * fail. Pinning both to `PUBLIC_ORIGIN` makes that check agree with
 * `originCheck`, which already accepts only `PUBLIC_ORIGIN`.
 */
export const pinToOrigin = (
  req: ExpressRequest,
  publicUrl: URL,
  next: NextFunction,
): void => {
  req.headers.host = publicUrl.host;
  // An own property shadows Express's `protocol` getter (and so `secure`).
  Object.defineProperty(req, 'protocol', { value: publicUrl.protocol.slice(0, -1) });
  next();
};

/** Raw-path single-fetch detection: React Router strips `.data` later. */
export const isSingleFetchPath = (path: string): boolean => path.endsWith('.data');

export interface CreateAppOptions {
  readonly build: ServerBuild | (() => Promise<ServerBuild>);
  readonly client: DbClient;
  readonly pool: ImagePool;
  /** `dist/client`; pass null to skip static serving (tests). */
  readonly clientDir: string | null;
  /**
   * The `serverContext` INSTANCE the server build's modules read. The
   * production entry passes the one `entry.server.tsx` re-exports; tests
   * (one module graph) omit it and get this package's own.
   */
  readonly serverContextKey?: RouterContext<ServerContext>;
  /** `PUBLIC_ORIGIN`: React Router sees every request at this origin. */
  readonly publicOrigin: string;
}

export const createApp = (options: CreateAppOptions): Express => {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(bodyLimitMiddleware);
  // gzip/deflate for HTML, JS, CSS and `.data` (text/x-script); the default
  // filter skips already-compressed types such as JPEG/WebP/PNG.
  app.use(compression());
  const publicUrl = new URL(options.publicOrigin);
  app.use((req, _res, next) => pinToOrigin(req, publicUrl, next));
  if (options.clientDir !== null) {
    app.use(
      '/assets',
      express.static(join(options.clientDir, 'assets'), {
        immutable: true,
        maxAge: '1y',
      }),
    );
    app.use(express.static(options.clientDir, { maxAge: '1h' }));
  }
  app.use(
    createRequestHandler({
      build: options.build,
      getLoadContext: (req) => {
        const provider = new RouterContextProvider();
        provider.set(options.serverContextKey ?? serverContext, {
          remoteAddress: req.socket.remoteAddress ?? '',
          singleFetch: isSingleFetchPath(req.path),
          nonce: randomBytes(18).toString('base64'),
          client: options.client,
          pool: options.pool,
        });
        return provider;
      },
    }),
  );
  return app;
};
