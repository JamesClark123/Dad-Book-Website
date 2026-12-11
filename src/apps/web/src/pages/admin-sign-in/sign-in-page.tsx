/**
 * SignInPage: the admin sign-in form (FR-014). It is a real POST form, so it
 * works before hydration and without JavaScript; once hydrated, submitting
 * raises `onSubmit(form)` instead and the route submits it client-side, so
 * the document — and the upload queue waiting for "sign in again, then
 * Resume" (T051) — survives. The button is disabled while `submitting`.
 * Refusals arrive as one generic, existence-blind message (FR-020)
 * rendered inline. Routing-agnostic: the route supplies the error and the
 * intents; the form posts to the URL it was served from.
 */

import { Button, Input, Label } from '@tms/components-react';
import type { FormEvent } from 'react';

export interface SignInPageProps {
  readonly error: string | null;
  /** T051: files held by the upload queue while signed out. */
  readonly waitingUploads?: number;
  /** Client-side submit; omitted → the native document POST. */
  readonly onSubmit?: (form: HTMLFormElement) => void;
  readonly submitting?: boolean;
}

const submitInApp = (
  event: FormEvent<HTMLFormElement>,
  onSubmit: SignInPageProps['onSubmit'],
): void => {
  if (onSubmit === undefined) {
    return;
  }
  event.preventDefault();
  onSubmit(event.currentTarget);
};

export const SignInPage = ({
  error,
  waitingUploads = 0,
  onSubmit,
  submitting = false,
}: SignInPageProps) => (
  <main className="flex min-h-screen flex-col items-center justify-center px-4">
    <form
      method="post"
      onSubmit={(event) => submitInApp(event, onSubmit)}
      className="flex w-full max-w-sm flex-col gap-4 rounded-lg border border-border bg-card p-6"
    >
      <h1 className="font-semibold text-foreground text-xl">Admin sign-in</h1>
      {waitingUploads > 0 && (
        <p role="status" className="text-muted-foreground text-sm">
          {waitingUploads} photo{waitingUploads === 1 ? ' is' : 's are'} waiting to
          upload. Sign in, then open the photo library and press Resume.
        </p>
      )}
      {error !== null && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor="sign-in-email">Email</Label>
        <Input
          id="sign-in-email"
          name="email"
          type="email"
          autoComplete="username"
          required
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="sign-in-password">Password</Label>
        <Input
          id="sign-in-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      <Button type="submit" disabled={submitting}>
        Sign in
      </Button>
    </form>
  </main>
);
