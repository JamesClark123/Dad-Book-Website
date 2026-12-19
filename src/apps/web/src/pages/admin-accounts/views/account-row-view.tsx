/**
 * AccountRowView: one admin in the accounts list — email (marked "(you)"
 * for the signed-in admin), password state, a Remove button behind a
 * confirm dialog, and a set-temporary-password form. The signed-in admin's
 * own row has no temporary-password form (that would sign them out and
 * mark their password temporary); it links to Change password instead (an
 * in-app link: plain clicks are raised as `onNavigate`, so the upload
 * queue survives). Both forms are plain POSTs handed to `onSubmit`, and
 * their submit buttons are disabled while `submitting`.
 */

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  buttonVariants,
  Input,
  Label,
} from '@tms/components-react';
import type { FormEvent } from 'react';
import React from 'react';
import { InAppLink, type NavigateIntent } from '../../../views/in-app-link.js';

export interface AdminAccountRowView {
  readonly id: string;
  readonly email: string;
  readonly passwordSelfSet: boolean;
  readonly mustChangePassword: boolean;
  readonly isSelf: boolean;
}

export type AccountFormSubmit = (event: FormEvent<HTMLFormElement>) => void;

interface RowFormProps {
  readonly account: AdminAccountRowView;
  readonly onSubmit?: AccountFormSubmit;
  /** True while a submission is under way: submit buttons are disabled. */
  readonly submitting?: boolean;
}

const passwordState = (account: AdminAccountRowView): string => {
  if (account.mustChangePassword) {
    return 'Temporary password — must choose their own at next sign-in';
  }
  return account.passwordSelfSet ? 'Password self-set' : 'Password set by someone else';
};

const RemoveDialog = ({ account, onSubmit, submitting }: RowFormProps) => (
  <AlertDialog>
    <AlertDialogTrigger asChild>
      <Button variant="destructive" size="sm">
        Remove
      </Button>
    </AlertDialogTrigger>
    <AlertDialogContent>
      <form method="post" className="flex flex-col gap-4" onSubmit={onSubmit}>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {account.email}?</AlertDialogTitle>
          <AlertDialogDescription>
            Their sessions end immediately. The last admin with a self-set password cannot
            be removed.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <input type="hidden" name="intent" value="remove" />
        <input type="hidden" name="accountId" value={account.id} />
        <AlertDialogFooter>
          <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
          <Button
            type="submit"
            disabled={submitting}
            className={buttonVariants({ variant: 'destructive' })}
          >
            Remove admin
          </Button>
        </AlertDialogFooter>
      </form>
    </AlertDialogContent>
  </AlertDialog>
);

const TemporaryPasswordForm = ({ account, onSubmit, submitting }: RowFormProps) => (
  <form method="post" className="flex flex-wrap items-end gap-2" onSubmit={onSubmit}>
    <input type="hidden" name="intent" value="set-password" />
    <input type="hidden" name="accountId" value={account.id} />
    <div className="flex min-w-60 flex-col gap-1">
      <Label htmlFor={`temp-${account.id}`}>
        Set a temporary password (expires in 72 h)
      </Label>
      <Input
        id={`temp-${account.id}`}
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={12}
      />
    </div>
    <Button type="submit" variant="outline" size="sm" disabled={submitting}>
      Set password
    </Button>
  </form>
);

const OwnPasswordNote = ({
  changePasswordHref,
  onNavigate,
}: {
  readonly changePasswordHref: string;
  readonly onNavigate?: NavigateIntent;
}) => (
  <p className="text-muted-foreground text-sm">
    To change your own password,{' '}
    <InAppLink
      className="text-primary underline underline-offset-4"
      href={changePasswordHref}
      onNavigate={onNavigate}
    >
      use Change password
    </InAppLink>{' '}
    (it asks for your current one and keeps you signed in).
  </p>
);

export interface AccountRowViewProps extends RowFormProps {
  /** Remount key: a new value closes the Remove dialog. */
  readonly dialogKey: number;
  /** Remount key: a new value clears the temporary-password field. */
  readonly formKey: number;
  readonly changePasswordHref: string;
  /** A plain click on the own-row Change password link. */
  readonly onNavigate?: NavigateIntent;
}

export const AccountRowView = React.memo(
  ({
    account,
    onSubmit,
    submitting,
    dialogKey,
    formKey,
    changePasswordHref,
    onNavigate,
  }: AccountRowViewProps) => (
    <li className="flex flex-col gap-3 rounded-md border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col">
          <span className="text-foreground text-sm">
            {account.email}
            {account.isSelf && ' (you)'}
          </span>
          <span className="text-muted-foreground text-xs">{passwordState(account)}</span>
        </div>
        <RemoveDialog
          key={dialogKey}
          account={account}
          onSubmit={onSubmit}
          submitting={submitting}
        />
      </div>
      {account.isSelf ? (
        <OwnPasswordNote
          changePasswordHref={changePasswordHref}
          onNavigate={onNavigate}
        />
      ) : (
        <TemporaryPasswordForm
          key={formKey}
          account={account}
          onSubmit={onSubmit}
          submitting={submitting}
        />
      )}
    </li>
  ),
);

AccountRowView.displayName = 'AccountRowView';
