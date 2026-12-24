/**
 * Document shell + app-wide providers only (react-routing skill §4): the
 * html skeleton, the design system's stylesheet, and the CSP nonce on every
 * framework-emitted inline script (contracts/http.md Headers). Anything a
 * user sees lives in a page.
 */

import type { ReactNode } from 'react';
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteError,
} from 'react-router';
import { useNonce } from './nonce-context.js';

import './app.css';

export const Layout = ({ children }: { readonly children: ReactNode }) => {
  const nonce = useNonce();
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration nonce={nonce} />
        <Scripts nonce={nonce} />
      </body>
    </html>
  );
};

export default function Root() {
  return <Outlet />;
}

/** Routes outside `_site`/`admin` (and unmatched URLs) land here; the
 * gated layouts render their own boundaries. Reveals nothing (SC-005). */
export const ErrorBoundary = () => {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="font-semibold text-2xl text-foreground">
        {notFound ? 'Page not found' : 'Something went wrong'}
      </h1>
      <a className="text-primary underline-offset-4 hover:underline" href="/">
        Back to the site
      </a>
    </main>
  );
};
