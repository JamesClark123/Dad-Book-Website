/**
 * AdminAccountsPage (T057; US5): list admins, add one (temporary password —
 * `must_change_password` + 72 h expiry, FR-018d), set another admin's
 * password (same markers, sessions ended, FR-018c), remove one (refused
 * when it would leave no self-set admin, FR-019). The signed-in admin's own
 * row links to Change password instead of offering a temporary password.
 * Every form is a plain POST handed to `onSubmit` (the route submits it
 * without a page reload), and every submit button is disabled while
 * `submitting`, so a double click can't send a form twice. The own-row
 * Change password link raises `onNavigate` (client-side, so the upload
 * queue survives). The route supplies the outcome message, or
 * `sessionEnded` when the session ended, in which case typed values stay.
 * A success clears the forms; any new outcome closes an open dialog.
 */

import { Button, Input, Label } from '@tms/components-react';
import { SESSION_ENDED_MESSAGE } from '../../views/admin-form-views.js';
import type { NavigateIntent } from '../../views/in-app-link.js';
import { useOutcomeKeys } from './hooks/use-outcome-keys.js';
import {
  type AccountFormSubmit,
  type AdminAccountRowView,
  AccountRowView,
} from './views/account-row-view.js';

export type { AdminAccountRowView } from './views/account-row-view.js';

export interface AccountsOutcome {
  readonly ok: boolean;
  readonly message: string;
}

/** The last submission's result: an outcome, or the session-ended refusal. */
export type AccountsActionResult = AccountsOutcome | { readonly sessionEnded: true };

export interface AdminAccountsPageProps {
  readonly admins: readonly AdminAccountRowView[];
  /** The route's action data, passed through as-is (a new object per submission). */
  readonly result: AccountsActionResult | null;
  readonly onSubmit?: AccountFormSubmit;
  /** True while a submission is under way: every submit button is disabled. */
  readonly submitting?: boolean;
  readonly changePasswordHref: string;
  /** A plain click on the own-row Change password link. */
  readonly onNavigate?: NavigateIntent;
}

const succeeded = (result: AccountsActionResult | null): boolean =>
  result !== null && 'ok' in result && result.ok;

const OutcomeMessage = ({ result }: { readonly result: AccountsActionResult | null }) => {
  if (result === null) {
    return null;
  }
  if ('sessionEnded' in result) {
    return (
      <p role="alert" className="text-destructive text-sm">
        {SESSION_ENDED_MESSAGE}
      </p>
    );
  }
  return (
    <p
      role={result.ok ? 'status' : 'alert'}
      className={result.ok ? 'text-primary text-sm' : 'text-destructive text-sm'}
    >
      {result.message}
    </p>
  );
};

const AddAdminForm = ({
  onSubmit,
  submitting,
}: {
  readonly onSubmit?: AccountFormSubmit;
  readonly submitting: boolean;
}) => (
  <form
    method="post"
    className="flex flex-col gap-4 rounded-md border border-border p-4"
    onSubmit={onSubmit}
  >
    <h2 className="font-semibold text-foreground text-lg">Add an admin</h2>
    <input type="hidden" name="intent" value="add" />
    <div className="flex flex-col gap-2">
      <Label htmlFor="add-email">Email</Label>
      <Input id="add-email" name="email" type="email" required />
    </div>
    <div className="flex flex-col gap-2">
      <Label htmlFor="add-password">
        Temporary password (at least 12 characters; they replace it at first sign-in,
        within 72 h)
      </Label>
      <Input
        id="add-password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={12}
      />
    </div>
    <div>
      <Button type="submit" disabled={submitting}>
        Add admin
      </Button>
    </div>
  </form>
);

export const AdminAccountsPage = ({
  admins,
  result,
  onSubmit,
  submitting = false,
  changePasswordHref,
  onNavigate,
}: AdminAccountsPageProps) => {
  const keys = useOutcomeKeys(result, succeeded(result));
  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <h1 className="font-semibold text-2xl text-foreground">Admin accounts</h1>
      <OutcomeMessage result={result} />
      <ul aria-label="Admins" className="flex flex-col gap-3">
        {admins.map((account) => (
          <AccountRowView
            key={account.id}
            account={account}
            onSubmit={onSubmit}
            submitting={submitting}
            dialogKey={keys.dialogsKey}
            formKey={keys.formsKey}
            changePasswordHref={changePasswordHref}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
      <AddAdminForm key={keys.formsKey} onSubmit={onSubmit} submitting={submitting} />
    </div>
  );
};
