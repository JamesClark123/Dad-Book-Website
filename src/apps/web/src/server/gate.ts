/**
 * The launch/session gate (T025; FR-011c, FR-014a): decides `full` /
 * `holding` / `unavailable` per request (priming the request's singleton
 * read for the loaders, request-singletons.ts), stores the decision in router
 * context, and — after `next()` — sets the document status, `Retry-After`,
 * `X-Robots-Tag` (pre-first-launch only) and `Cache-Control`. The
 * `FullViewGrant` is constructed here and nowhere else; readers in
 * `public-content.ts` demand it, so gated loaders cannot read content.
 */

import type { SiteSettingsRow, ValidatedSession } from '@tms/main-postgres';
import type { MiddlewareFunction } from 'react-router';
import {
  type GateContext,
  gateContext,
  getServer,
  type ReadableContext,
} from './app-context.js';
import type { FullViewGrant, GateDecision } from './gate-decision.js';
import { primeSingletons } from './request-singletons.js';
import { isFullySetUp, readSession } from './session.js';

// The ONLY FullViewGrant in existence (gate-decision.ts). The cast is the
// branded type's single sanctioned construction site.
const GRANT = Object.freeze({}) as FullViewGrant;

/** The grant for this request, or null when gated or the gate didn't run. */
export const getFullViewGrant = (context: ReadableContext): FullViewGrant | null => {
  try {
    return context.get(gateContext).decision === 'full' ? GRANT : null;
  } catch {
    return null;
  }
};

export const getGate = (context: ReadableContext): GateContext =>
  context.get(gateContext);

export const UNAVAILABLE_RETRY_AFTER_SECONDS = 300;

/**
 * Exported for unit tests: the response-side effects of a gate decision. A
 * single-fetch (`.data`) response keeps its own status: the client decodes
 * it and renders the 503 page itself, and a proxy that replaces 5xx bodies
 * would otherwise break in-app navigation.
 */
export const applyGateHeaders = (
  response: Response,
  gate: GateContext,
  singleFetch: boolean,
): Response => {
  response.headers.set(
    'Cache-Control',
    gate.adminRendered ? 'private, no-store' : 'no-cache',
  );
  if (gate.decision === 'holding' && gate.preFirstLaunch) {
    response.headers.set('X-Robots-Tag', 'noindex');
  }
  if (gate.decision === 'unavailable') {
    response.headers.set('Retry-After', String(UNAVAILABLE_RETRY_AFTER_SECONDS));
    if (!singleFetch && response.status === 200) {
      return new Response(response.body, { status: 503, headers: response.headers });
    }
  }
  return response;
};

const decide = (
  settings: SiteSettingsRow,
  session: ValidatedSession | null,
): GateContext => {
  // A must_change_password session is a visitor on public routes (FR-018d).
  const adminView = session !== null && isFullySetUp(session);
  const decision: GateDecision =
    settings.launched || adminView
      ? 'full'
      : settings.launchedOnce
        ? 'unavailable'
        : 'holding';
  return { decision, preFirstLaunch: !settings.launchedOnce, adminRendered: adminView };
};

export const siteGateMiddleware: MiddlewareFunction<Response> = async (
  { request, context },
  next,
) => {
  const server = getServer(context);
  // One round trip: the singletons (shared with this request's loaders)
  // and the session, in parallel.
  const [singletons, session] = await Promise.all([
    primeSingletons(context, server.client.db),
    readSession(request, server.client.db),
  ]);
  const gate = decide(singletons.settings, session);
  context.set(gateContext, gate);
  const response = await next();
  return applyGateHeaders(response, gate, server.singleFetch === true);
};
