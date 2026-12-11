/**
 * `/admin/accounts` (T057; US5): list/add/remove admins and set another
 * admin's temporary password. Under the admin layout's middleware, with
 * `getAdmin` in loader and action; the action itself is
 * `server/account-actions.ts`. The page's forms are submitted through the
 * router (`useRouterFormSubmit`) and disabled while one is pending, the
 * own-row Change password link navigates client-side, and `clientAction`
 * turns the guards' session-ended refusal into inline data so typed values
 * survive it.
 */

import { listAdmins } from '@tms/main-postgres';
import { useRouterFormSubmit } from '../hooks/use-router-form-submit.js';
import { useNavigateIntent, useSubmissionPending } from '../hooks/use-router-intents.js';
import { AdminAccountsPage } from '../pages/admin-accounts/index.js';
import { type AccountOutcome, runAccountAction } from '../server/account-actions.js';
import { getAdmin, getServer } from '../server/app-context.js';
import { withSessionEnded } from '../utils/session-ended.js';
import type { Route } from './+types/admin.accounts';

export const meta: Route.MetaFunction = () => [{ title: 'Admin accounts' }];

export const loader = async ({ context }: Route.LoaderArgs) => {
  const admin = getAdmin(context);
  const { client } = getServer(context);
  const admins = (await listAdmins(client.db)).map((row) => ({
    id: row.id,
    email: row.email,
    passwordSelfSet: row.passwordSelfSet,
    mustChangePassword: row.mustChangePassword,
    isSelf: row.id === admin.accountId,
  }));
  return { admins };
};

export const action = async ({
  request,
  context,
}: Route.ActionArgs): Promise<AccountOutcome> => {
  const admin = getAdmin(context);
  const { client } = getServer(context);
  return runAccountAction(client.db, admin.accountId, await request.formData());
};

export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  withSessionEnded(serverAction);

export default function AdminAccountsRoute({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const onSubmit = useRouterFormSubmit();
  const onNavigate = useNavigateIntent();
  const submitting = useSubmissionPending();
  return (
    <AdminAccountsPage
      admins={loaderData.admins}
      result={actionData ?? null}
      onSubmit={onSubmit}
      submitting={submitting}
      changePasswordHref="/admin/change-password"
      onNavigate={onNavigate}
    />
  );
}
