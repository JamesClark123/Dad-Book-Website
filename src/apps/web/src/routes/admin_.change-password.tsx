/**
 * `/admin/change-password` (T045), OUTSIDE the authenticated layout: with
 * sign-out, the only route a `must_change_password` session may use
 * (FR-018d). Middleware: store-health + noStore (rendered for a signed-in
 * session — Back must not restore it from the bfcache after sign-out) +
 * `requireSessionAllowingPasswordChange` + the origin check. Success
 * rotates the submitter's session (FR-018c) and lands on `/admin`; a
 * session that ended meanwhile (including a reset by another admin between
 * verification and commit) gets the page's session-ended message, as does
 * the guard's refusal (`clientAction`). "Set password" is disabled while a
 * submission is pending; "Back to admin" navigates client-side and Sign out
 * confirms unsent uploads first, so the upload queue survives this page.
 */

import { data, redirect } from 'react-router';
import { env } from '../env.js';
import { useRouterFormSubmit } from '../hooks/use-router-form-submit.js';
import { useNavigateIntent, useSubmissionPending } from '../hooks/use-router-intents.js';
import { ChangePasswordPage } from '../pages/admin-change-password/index.js';
import { confirmSignOut } from '../pages/admin-photos/confirm-sign-out.js';
import { getServer, passwordChangeSessionContext } from '../server/app-context.js';
import { changePassword } from '../server/change-password.js';
import {
  noStore,
  originCheck,
  requireSessionAllowingPasswordChange,
} from '../server/guards.js';
import {
  hashSessionToken,
  serializeSessionCookie,
  sessionTokenFromRequest,
} from '../server/session.js';
import { storeHealthMiddleware, unavailableNoStore } from '../server/store-health.js';
import { withSessionEnded } from '../utils/session-ended.js';
import type { Route } from './+types/admin_.change-password';

export const middleware: Route.MiddlewareFunction[] = [
  unavailableNoStore,
  storeHealthMiddleware,
  noStore,
  requireSessionAllowingPasswordChange,
  originCheck,
];

export const meta: Route.MetaFunction = () => [
  { title: 'Choose a new password' },
  { name: 'robots', content: 'noindex' },
];

export const loader = ({ context }: Route.LoaderArgs) => {
  const session = context.get(passwordChangeSessionContext);
  return { email: session.email, forced: session.mustChangePassword };
};

export const action = async ({ request, context }: Route.ActionArgs) => {
  const { client } = getServer(context);
  const session = context.get(passwordChangeSessionContext);
  const form = await request.formData();
  const outcome = await changePassword(
    client.db,
    {
      accountId: session.accountId,
      email: session.email,
      // The guard admitted this request, so its cookie is present.
      sessionTokenHash: hashSessionToken(sessionTokenFromRequest(request) ?? ''),
    },
    {
      currentPassword: String(form.get('currentPassword') ?? ''),
      newPassword: String(form.get('newPassword') ?? ''),
    },
  );
  if (outcome.kind === 'refused') {
    return { field: outcome.field, message: outcome.message };
  }
  if (outcome.kind === 'session-ended') {
    return data({ sessionEnded: true as const }, { status: 401 });
  }
  throw redirect('/admin', {
    headers: {
      'Set-Cookie': serializeSessionCookie(outcome.token, env.PUBLIC_ORIGIN),
    },
  });
};

export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  withSessionEnded(serverAction);

export default function ChangePasswordRoute({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const onSubmit = useRouterFormSubmit();
  const onNavigate = useNavigateIntent();
  const submitting = useSubmissionPending();
  const refusal = actionData !== undefined && 'field' in actionData ? actionData : null;
  return (
    <ChangePasswordPage
      email={loaderData.email}
      forced={loaderData.forced}
      errorField={refusal?.field ?? null}
      errorMessage={refusal?.message ?? null}
      sessionEnded={actionData !== undefined && 'sessionEnded' in actionData}
      result={actionData ?? null}
      onSubmit={onSubmit}
      submitting={submitting}
      signOutAction="/admin/sign-out"
      onSignOutSubmit={confirmSignOut}
      backHref="/admin"
      onNavigate={onNavigate}
    />
  );
}
