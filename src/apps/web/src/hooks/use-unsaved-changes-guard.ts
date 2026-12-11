/**
 * useUnsavedChangesGuard: while a form holds unsaved edits, leaving asks
 * first — a full page unload (reload, closing the tab, a plain link) through
 * the browser's own `beforeunload` prompt, and an in-app navigation to
 * another page through React Router's `useBlocker` and a confirm dialog.
 * Revalidations and `useFetcher` saves are not navigations and pass freely.
 */

import { useEffect } from 'react';
import { type Blocker, useBlocker } from 'react-router';

export const UNSAVED_CHANGES_PROMPT =
  'You have unsaved changes on this page. Leave without saving them?';

const askBeforeUnload = (event: BeforeUnloadEvent): void => {
  event.preventDefault();
};

const listenWhileDirty = (dirty: boolean): (() => void) | undefined => {
  if (!dirty) {
    return undefined;
  }
  window.addEventListener('beforeunload', askBeforeUnload);
  return () => window.removeEventListener('beforeunload', askBeforeUnload);
};

interface LocationPair {
  readonly currentLocation: { readonly pathname: string };
  readonly nextLocation: { readonly pathname: string };
}

/** Only a move to another page loses the form; same-page updates don't. */
export const leavesPageWhileDirty = (
  dirty: boolean,
  { currentLocation, nextLocation }: LocationPair,
): boolean => dirty && currentLocation.pathname !== nextLocation.pathname;

const confirmLeaving = (message: string): boolean => window.confirm(message);

export const settleBlockedNavigation = (
  blocker: Blocker,
  confirm: (message: string) => boolean,
): void => {
  if (blocker.state !== 'blocked') {
    return;
  }
  if (confirm(UNSAVED_CHANGES_PROMPT)) {
    blocker.proceed();
    return;
  }
  blocker.reset();
};

export const useUnsavedChangesGuard = (
  dirty: boolean,
  confirm: (message: string) => boolean = confirmLeaving,
): void => {
  useEffect(() => listenWhileDirty(dirty), [dirty]);
  const blocker = useBlocker((locations) => leavesPageWhileDirty(dirty, locations));
  useEffect(() => settleBlockedNavigation(blocker, confirm), [blocker, confirm]);
};
