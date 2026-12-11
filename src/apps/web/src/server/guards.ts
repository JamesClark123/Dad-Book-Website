/**
 * Shared route middleware (T023; research R17):
 * - `noStore` sets `Cache-Control: private, no-store` on the response
 *   (admin layout and every `admin_.*` route).
 * - `originCheck` refuses every mutation whose `Origin` header is missing or
 *   differs from `PUBLIC_ORIGIN`, with a short page naming where to sign in.
 * - `requireAdmin` admits only fully set-up sessions: GETs (document and
 *   `.data`) throw a redirect to sign-in/change-password; actions get a 401
 *   (403 for a must-change session) that never redirects, so unsaved form
 *   input survives (SC-005, FR-018d): `{ sessionEnded: true }` JSON for
 *   React Router's single-fetch (turned into inline data on the client by
 *   `sessionEndedClientAction`), a short HTML page for a native document
 *   POST, which would otherwise render the raw JSON.
 * - `requireSessionAllowingPasswordChange` admits `must_change_password`
 *   sessions too (the change-password route itself).
 */

import type { MiddlewareFunction } from 'react-router';
import { redirect } from 'react-router';
import { env } from '../env.js';
import { adminContext, getServer, passwordChangeSessionContext } from './app-context.js';
import { isFullySetUp, readSession } from './session.js';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const noStore: MiddlewareFunction<Response> = async (_args, next) => {
  const response = await next();
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
};

/** A minimal standalone page (no app shell: the guard runs before React). */
const refusalPage = (status: number, title: string, bodyHtml: string): Response =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<title>${title}</title></head><body><h1>${title}</h1>${bodyHtml}</body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );

const originRefusalPage = (): Response =>
  refusalPage(
    403,
    'Request refused',
    `<p>This request came from a different origin. ` +
      `Please sign in at <a href="${env.PUBLIC_ORIGIN}/admin">${env.PUBLIC_ORIGIN}/admin</a>.</p>`,
  );

/** CSRF: a mutation's `Origin` must equal `PUBLIC_ORIGIN`; absent is refused
 * like mismatched (every supported browser sends it on POST). */
export const originCheck: MiddlewareFunction<Response> = async ({ request }, next) => {
  if (
    MUTATING.has(request.method) &&
    request.headers.get('origin') !== env.PUBLIC_ORIGIN
  ) {
    return originRefusalPage();
  }
  return next();
};

const isGet = (request: Request): boolean =>
  request.method === 'GET' || request.method === 'HEAD';

/**
 * A native `<form method="post">` submission (no JavaScript yet) navigates
 * to whatever the action answers, so it gets a readable page; React Router's
 * single-fetch `fetch()` (Sec-Fetch-Dest: empty, Accept: *\/*) keeps the
 * JSON body, which `sessionEndedClientAction` (utils/session-ended.ts)
 * turns into inline "session ended" data with the form's values kept.
 */
export const isDocumentRequest = (request: Request): boolean => {
  const destination = request.headers.get('sec-fetch-dest');
  if (destination !== null) {
    return destination === 'document';
  }
  return (request.headers.get('accept') ?? '').includes('text/html');
};

const sessionEndedRefusal = (request: Request): Response =>
  isDocumentRequest(request)
    ? refusalPage(
        401,
        'Your session has ended',
        `<p>Nothing was saved. Sign in again, then use Back to return to the form and resubmit. ` +
          `<a href="/admin/sign-in">Sign in</a></p>`,
      )
    : Response.json({ sessionEnded: true }, { status: 401 });

const passwordChangeRequiredRefusal = (request: Request): Response =>
  isDocumentRequest(request)
    ? refusalPage(
        403,
        'Choose a new password first',
        `<p>Your account must replace its temporary password before it can make changes. ` +
          `<a href="/admin/change-password">Choose a new password</a></p>`,
      )
    : Response.json({ sessionEnded: true }, { status: 403 });

export const requireAdmin: MiddlewareFunction<Response> = async (
  { request, context },
  next,
) => {
  const { client } = getServer(context);
  const session = await readSession(request, client.db);
  if (session === null) {
    if (isGet(request)) {
      throw redirect('/admin/sign-in');
    }
    return sessionEndedRefusal(request);
  }
  if (!isFullySetUp(session)) {
    // FR-018d: no access except the change-password step, through any
    // interface. GETs go there; actions are refused without redirecting.
    if (isGet(request)) {
      throw redirect('/admin/change-password');
    }
    return passwordChangeRequiredRefusal(request);
  }
  context.set(adminContext, session);
  return next();
};

export const requireSessionAllowingPasswordChange: MiddlewareFunction<Response> = async (
  { request, context },
  next,
) => {
  const { client } = getServer(context);
  const session = await readSession(request, client.db);
  if (session === null) {
    if (isGet(request)) {
      throw redirect('/admin/sign-in');
    }
    return sessionEndedRefusal(request);
  }
  context.set(passwordChangeSessionContext, session);
  return next();
};
