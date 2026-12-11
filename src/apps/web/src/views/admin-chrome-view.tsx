/**
 * AdminChromeView: the admin panel's frame — nav to every admin surface
 * (including your own "Change password"), the signed-in email, a sign-out
 * POST form (the only mutation here; the route layer owns everything
 * else), and a slot for the upload-queue status line (T051). Internal
 * links are `InAppLink`s: real hrefs, with plain clicks raised as
 * `onNavigate` so the route navigates client-side and the upload queue
 * survives. Routing-agnostic.
 */

import { Button } from '@tms/components-react';
import type { FormEvent, ReactNode } from 'react';
import { InAppLink, type NavigateIntent } from './in-app-link.js';

export interface AdminChromeViewProps {
  readonly email: string;
  /** The upload-queue status line (T051); null renders nothing. */
  readonly queueLine?: ReactNode;
  /** Returns false to cancel the sign-out (unsent uploads confirm, T051). */
  readonly onSignOutSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  /** A plain click on an internal link; omitted → full document loads. */
  readonly onNavigate?: NavigateIntent;
  readonly children: ReactNode;
}

const NAV = [
  { label: 'Dashboard', href: '/admin' },
  { label: 'Book', href: '/admin/book' },
  { label: 'Author', href: '/admin/author' },
  { label: 'Site', href: '/admin/site' },
  { label: 'Photos', href: '/admin/photos' },
  { label: 'Accounts', href: '/admin/accounts' },
  { label: 'Change password', href: '/admin/change-password' },
] as const;

const NAV_LINK_CLASS =
  'text-foreground text-sm underline-offset-4 hover:text-primary hover:underline';

export const AdminChromeView = ({
  email,
  queueLine,
  onSignOutSubmit,
  onNavigate,
  children,
}: AdminChromeViewProps) => (
  <div className="flex min-h-screen flex-col">
    <header className="border-border border-b bg-card">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <nav aria-label="Admin" className="flex flex-wrap items-center gap-4">
          {NAV.map((entry) => (
            <InAppLink
              key={entry.href}
              href={entry.href}
              onNavigate={onNavigate}
              className={NAV_LINK_CLASS}
            >
              {entry.label}
            </InAppLink>
          ))}
          <InAppLink
            href="/"
            onNavigate={onNavigate}
            className="text-muted-foreground text-sm underline-offset-4 hover:text-primary hover:underline"
          >
            View site
          </InAppLink>
        </nav>
        <div className="flex items-center gap-3">
          <span className="text-muted-foreground text-sm">{email}</span>
          <form method="post" action="/admin/sign-out" onSubmit={onSignOutSubmit}>
            <Button type="submit" variant="outline" size="sm">
              Sign out
            </Button>
          </form>
        </div>
      </div>
      {queueLine}
    </header>
    <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</div>
  </div>
);
