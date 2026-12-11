/**
 * The authenticated admin layout (T046; research R17). Middleware for every
 * page, `.data`, action and resource request beneath it: store-health →
 * `requireAdmin` (GETs redirect to sign-in/change-password — both OUTSIDE
 * this layout, so no loop; actions get 401/403 and never redirect) → the
 * CSRF origin check on non-GET → `private, no-store` on every response.
 * Children also call `getAdmin(context)` themselves (defense in depth).
 * The layout reports the session's admin id to the upload-queue store from
 * a layout effect, renders the chrome's queue line through
 * `pauseVisibleFor` (T051 notes (a)/(f)), and turns the chrome's link
 * clicks into client-side navigations so the queue survives them.
 */

import { useLayoutEffect } from 'react';
import { Outlet } from 'react-router';
import { useNavigateIntent } from '../hooks/use-router-intents.js';
import { observeQueueAdmin, useUploadQueue } from '../hooks/use-upload-queue.js';
import { confirmSignOut } from '../pages/admin-photos/confirm-sign-out.js';
import {
  pauseVisibleFor,
  type QueueSnapshot,
  waitingCount,
} from '../pages/admin-photos/upload-queue.js';
import { TemporaryErrorPage } from '../pages/holding/index.js';
import { getAdmin } from '../server/app-context.js';
import { noStore, originCheck, requireAdmin } from '../server/guards.js';
import { storeHealthMiddleware, unavailableNoStore } from '../server/store-health.js';
import { AdminChromeView } from '../views/admin-chrome-view.js';
import { InAppLink, type NavigateIntent } from '../views/in-app-link.js';
import type { Route } from './+types/admin';

export const middleware: Route.MiddlewareFunction[] = [
  unavailableNoStore,
  noStore,
  storeHealthMiddleware,
  requireAdmin,
  originCheck,
];

export const loader = ({ context }: Route.LoaderArgs) => {
  const admin = getAdmin(context);
  // `adminId` is what T051's upload queue records (`observeAdmin`).
  return { adminId: admin.accountId, email: admin.email };
};

const QueueLine = ({
  snapshot,
  adminId,
  onNavigate,
}: {
  readonly snapshot: QueueSnapshot;
  readonly adminId: string;
  readonly onNavigate: NavigateIntent;
}) => {
  const waiting = waitingCount(snapshot);
  const paused = pauseVisibleFor(snapshot, adminId);
  if (waiting === 0 && !paused) {
    return null;
  }
  return (
    <p className="mx-auto w-full max-w-5xl px-4 pb-2 text-muted-foreground text-sm">
      {waiting} photo{waiting === 1 ? '' : 's'} waiting to upload
      {paused ? ' (paused)' : ''} —{' '}
      <InAppLink
        className="text-primary underline underline-offset-4"
        href="/admin/photos"
        onNavigate={onNavigate}
      >
        open the photo library
      </InAppLink>
    </p>
  );
};

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  const queue = useUploadQueue();
  const onNavigate = useNavigateIntent();
  const { adminId } = loaderData;
  useLayoutEffect(() => observeQueueAdmin(adminId), [adminId]);
  return (
    <AdminChromeView
      email={loaderData.email}
      queueLine={
        <QueueLine snapshot={queue.snapshot} adminId={adminId} onNavigate={onNavigate} />
      }
      onSignOutSubmit={confirmSignOut}
      onNavigate={onNavigate}
    >
      <Outlet />
    </AdminChromeView>
  );
}

/** FR-018f: the store-health 503 renders the detail-free page here too. */
export const ErrorBoundary = () => <TemporaryErrorPage />;
