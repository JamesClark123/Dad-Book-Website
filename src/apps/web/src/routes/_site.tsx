/**
 * The pathless layout over every public page (T025; research R17): the
 * store-health guard and launch/session gate run as middleware for every
 * matched request — documents, `.data`, and actions alike. The layout's own
 * loader returns exactly `{ decision, authorName }` when gated (the narrow
 * holding reader) and `{ decision, chrome, year }` only for `full`, so
 * holding hydration payloads carry nothing the holding page doesn't show
 * (FR-014a, FR-011c). The footer's copyright year is computed here, once,
 * on the server, so the client can't hydrate a different year.
 */

import { Outlet } from 'react-router';
import { HoldingPage, TemporaryErrorPage } from '../pages/holding/index.js';
import { SiteFooterView } from '../views/site-footer-view.js';
import { SiteHeaderView } from '../views/site-header-view.js';
import { getServer } from '../server/app-context.js';
import type { GateDecision } from '../server/gate-decision.js';
import { getFullViewGrant, getGate, siteGateMiddleware } from '../server/gate.js';
import { readHoldingView, readSiteChrome } from '../server/public-content.js';
import { requestSingletons } from '../server/request-singletons.js';
import { storeHealthMiddleware, unavailableNoStore } from '../server/store-health.js';
import type { Route } from './+types/_site';

export const middleware: Route.MiddlewareFunction[] = [
  unavailableNoStore,
  storeHealthMiddleware,
  siteGateMiddleware,
];

export const loader = async ({ context }: Route.LoaderArgs) => {
  const { client } = getServer(context);
  const singletons = await requestSingletons(context, client.db);
  const grant = getFullViewGrant(context);
  if (grant === null) {
    // No grant means the decision was not `full`; the narrowing makes the
    // layout component's union discriminate.
    const decision = getGate(context).decision as Exclude<GateDecision, 'full'>;
    return { decision, authorName: readHoldingView(singletons).authorName } as const;
  }
  const adminPreview = getGate(context).adminRendered;
  return {
    decision: 'full' as const,
    chrome: await readSiteChrome(grant, { db: client.db, singletons, adminPreview }),
    year: new Date().getFullYear(),
  };
};

/** Client navigations re-evaluate the gate on every move (research R17). */
export const shouldRevalidate = () => true;

export default function SiteLayout({ loaderData }: Route.ComponentProps) {
  if (loaderData.decision !== 'full') {
    return (
      <HoldingPage
        authorName={loaderData.authorName ?? null}
        unavailable={loaderData.decision === 'unavailable'}
      />
    );
  }
  // T042: the chrome wraps only full-decision public pages — never the
  // holding page, the 503 page, or /admin/** (which sits outside _site).
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeaderView chrome={loaderData.chrome} />
      <div className="flex-1">
        <Outlet />
      </div>
      <SiteFooterView chrome={loaderData.chrome} year={loaderData.year} />
    </div>
  );
}

/** FR-018f: the store-health 503 (and any other layout error) renders the
 * detail-free temporary-error page. */
export const ErrorBoundary = () => <TemporaryErrorPage />;
