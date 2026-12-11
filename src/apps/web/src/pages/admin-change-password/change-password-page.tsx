/**
 * ChangePasswordPage: the (possibly forced) password change (FR-018d). The
 * current password is always required — for a forced change that is the
 * temporary password itself. The form is a plain POST handed to `onSubmit`
 * (the route submits it without a page reload), and "Set password" is
 * disabled while `submitting`, so a double click can't send it twice.
 * Field-level refusals render inline next to their input. A session that
 * ended shows this page's own session-ended message (most likely another
 * admin reset this password) and clears the current-password field, whose
 * value is then stale; the new password stays. A Sign out button (a
 * native POST to `signOutAction`, handed to `onSignOutSubmit` first, which
 * may cancel it) is always there, so someone holding a temporary password
 * on a shared machine can end their session without finishing the change;
 * a voluntary change also gets an in-app link back to the admin panel
 * (plain clicks raised as `onNavigate`, so the upload queue survives).
 */

import { Button, Input, Label } from '@tms/components-react';
import type { FormEvent } from 'react';
import { InAppLink, type NavigateIntent } from '../../views/in-app-link.js';
import { useSessionEndedKey } from './hooks/use-session-ended-key.js';

export const CHANGE_PASSWORD_SESSION_ENDED_MESSAGE =
  'Your session ended, possibly because another admin reset your password. Sign in again, then change your password.';

export interface ChangePasswordPageProps {
  readonly email: string;
  /** True while `must_change_password` forces this step. */
  readonly forced: boolean;
  readonly errorField: 'currentPassword' | 'newPassword' | null;
  readonly errorMessage: string | null;
  /** The last submission was refused because the session ended. */
  readonly sessionEnded?: boolean;
  /** The route's action data as-is (a new object per submission): each new
   * session-ended result clears the current-password field. */
  readonly result?: unknown;
  readonly onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  /** True while a submission is under way: "Set password" is disabled. */
  readonly submitting?: boolean;
  /** Where the Sign out form POSTs. */
  readonly signOutAction: string;
  /** Runs before the sign-out POST; may cancel it (unsent uploads, T051). */
  readonly onSignOutSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  /** The admin panel, linked when the change isn't forced. */
  readonly backHref: string;
  /** A plain click on "Back to admin"; omitted → a full document load. */
  readonly onNavigate?: NavigateIntent;
}

const FieldError = ({
  id,
  message,
}: {
  readonly id: string;
  readonly message: string;
}) => (
  <p id={id} role="alert" className="text-destructive text-sm">
    {message}
  </p>
);

type AccountBarProps = Pick<
  ChangePasswordPageProps,
  'forced' | 'signOutAction' | 'onSignOutSubmit' | 'backHref' | 'onNavigate'
>;

const AccountBar = ({
  forced,
  signOutAction,
  onSignOutSubmit,
  backHref,
  onNavigate,
}: AccountBarProps) => (
  <div className="flex w-full max-w-sm items-center justify-between gap-3">
    {forced ? (
      <span />
    ) : (
      <InAppLink
        href={backHref}
        onNavigate={onNavigate}
        className="text-foreground text-sm underline-offset-4 hover:text-primary hover:underline"
      >
        Back to admin
      </InAppLink>
    )}
    <form method="post" action={signOutAction} onSubmit={onSignOutSubmit}>
      <Button type="submit" variant="outline" size="sm">
        Sign out
      </Button>
    </form>
  </div>
);

type CurrentPasswordFieldProps = Pick<
  ChangePasswordPageProps,
  'forced' | 'errorField' | 'errorMessage'
>;

const CurrentPasswordField = ({
  forced,
  errorField,
  errorMessage,
}: CurrentPasswordFieldProps) => (
  <div className="flex flex-col gap-2">
    <Label htmlFor="current-password">
      {forced ? 'Temporary password' : 'Current password'}
    </Label>
    <Input
      id="current-password"
      name="currentPassword"
      type="password"
      autoComplete="current-password"
      required
      aria-invalid={errorField === 'currentPassword' || undefined}
      aria-describedby={
        errorField === 'currentPassword' ? 'current-password-error' : undefined
      }
    />
    {errorField === 'currentPassword' && errorMessage !== null && (
      <FieldError id="current-password-error" message={errorMessage} />
    )}
  </div>
);

export const ChangePasswordPage = ({
  email,
  forced,
  errorField,
  errorMessage,
  sessionEnded = false,
  result = null,
  onSubmit,
  submitting = false,
  signOutAction,
  onSignOutSubmit,
  backHref,
  onNavigate,
}: ChangePasswordPageProps) => {
  const currentPasswordKey = useSessionEndedKey(result, sessionEnded);
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-4">
      <AccountBar
        forced={forced}
        signOutAction={signOutAction}
        onSignOutSubmit={onSignOutSubmit}
        backHref={backHref}
        onNavigate={onNavigate}
      />
      <form
        method="post"
        onSubmit={onSubmit}
        className="flex w-full max-w-sm flex-col gap-4 rounded-lg border border-border bg-card p-6"
      >
        <h1 className="font-semibold text-foreground text-xl">Choose a new password</h1>
        <p className="text-muted-foreground text-sm">
          {forced
            ? `Before ${email} can use the admin panel, replace the temporary password with one of your own.`
            : `Signed in as ${email}.`}
        </p>
        <CurrentPasswordField
          key={currentPasswordKey}
          forced={forced}
          errorField={errorField}
          errorMessage={errorMessage}
        />
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-password">New password (at least 12 characters)</Label>
          <Input
            id="new-password"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            aria-invalid={errorField === 'newPassword' || undefined}
            aria-describedby={
              errorField === 'newPassword' ? 'new-password-error' : undefined
            }
          />
          {errorField === 'newPassword' && errorMessage !== null && (
            <FieldError id="new-password-error" message={errorMessage} />
          )}
        </div>
        {sessionEnded && (
          <p role="alert" className="text-destructive text-sm">
            {CHANGE_PASSWORD_SESSION_ENDED_MESSAGE}
          </p>
        )}
        <Button type="submit" disabled={submitting}>
          Set password
        </Button>
      </form>
    </main>
  );
};
