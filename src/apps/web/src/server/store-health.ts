/**
 * Store-health guard (T025; FR-018f): a server that cannot read the store,
 * or reads a store with zero admin accounts, serves only the 503
 * temporary-error page — public pages AND admin panel — writes nothing, and
 * logs the specific reason plus the store's identity (credentials redacted)
 * and whether it holds the site's content. A request carrying the
 * uploader's `X-Requested-With: tms-uploader` header gets the 503 as JSON
 * `{ ok: false, code: "unavailable" }` instead (no retry delay: the
 * uploader pauses on it rather than retrying). A HEALTHY result is reused
 * for `HEALTHY_CACHE_MS` per database, so a page view and its image
 * requests don't each count admins; an unhealthy store is re-checked on
 * every request, and a store that breaks inside the window surfaces as a
 * loader error rendered by the same temporary-error boundary.
 */

import { countAdmins, type Db } from '@tms/main-postgres';
import { data, type MiddlewareFunction } from 'react-router';
import { env } from '../env.js';
import { getServer } from './app-context.js';

export const UPLOADER_HEADER = 'x-requested-with';
export const UPLOADER_HEADER_VALUE = 'tms-uploader';

export const isUploaderRequest = (request: Request): boolean =>
  request.headers.get(UPLOADER_HEADER) === UPLOADER_HEADER_VALUE;

/** The configured store's identity with credentials redacted (FR-018f). */
export const storeIdentity = (databaseUrl: string = env.DATABASE_URL): string => {
  try {
    const url = new URL(databaseUrl);
    url.password = url.password === '' ? '' : 'redacted';
    url.username = url.username === '' ? '' : 'redacted';
    return url.toString();
  } catch {
    return '<unparseable DATABASE_URL>';
  }
};

export type StoreHealth =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

export const checkStoreHealth = async (
  db: Db,
  log: (message: string) => void = (message) => console.error(message),
): Promise<StoreHealth> => {
  let reason: string;
  let hasContent = 'unknown';
  try {
    const admins = await countAdmins(db);
    if (admins > 0) {
      return { ok: true };
    }
    reason = 'the store holds zero admin accounts';
    hasContent = 'yes';
  } catch (error) {
    reason = `store read failed: ${error instanceof Error ? error.message : String(error)}`;
  }
  log(
    `store unavailable (FR-018f): ${reason}; store: ${storeIdentity()}; holds site content: ${hasContent}`,
  );
  return { ok: false, reason };
};

export const HEALTHY_CACHE_MS = 5_000;

// Keyed by client: production has exactly one, tests a handful.
const healthyUntil = new Map<Db, number>();

/** Test hook: forget every cached healthy result. */
export const forgetHealthyStores = (): void => {
  healthyUntil.clear();
};

/** `checkStoreHealth`, with a healthy result reused for a few seconds. */
export const checkStoreHealthCached = async (
  db: Db,
  now: number = Date.now(),
): Promise<StoreHealth> => {
  if ((healthyUntil.get(db) ?? 0) > now) {
    return { ok: true };
  }
  const health = await checkStoreHealth(db);
  if (health.ok) {
    healthyUntil.set(db, now + HEALTHY_CACHE_MS);
  }
  return health;
};

export const uploaderUnavailableJson = (): Response =>
  Response.json({ ok: false, code: 'unavailable' }, { status: 503 });

/**
 * Outer wrapper for layouts that use `storeHealthMiddleware`: the thrown
 * 503's `data()` headers are not applied to the rendered error document, so
 * this sets the FR-018f page's `no-store` after the boundary rendered it.
 * Runs FIRST in the middleware array (outermost).
 */
export const unavailableNoStore: MiddlewareFunction<Response> = async (_args, next) => {
  const response = await next();
  if (response.status === 503 && !response.headers.has('Cache-Control')) {
    response.headers.set('Cache-Control', 'private, no-store');
  }
  return response;
};

/**
 * Middleware form: unhealthy → JSON for the uploader, otherwise a thrown
 * 503 rendered by the nearest layout `ErrorBoundary` as the temporary-error
 * page (research R17).
 */
export const storeHealthMiddleware: MiddlewareFunction<Response> = async (
  { request, context },
  next,
) => {
  const { client } = getServer(context);
  const health = await checkStoreHealthCached(client.db);
  if (!health.ok) {
    if (isUploaderRequest(request)) {
      return uploaderUnavailableJson();
    }
    throw data(
      { storeUnavailable: true },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }
  return next();
};
