/**
 * useMobileMenu: open state for the header's collapsed menu (a modal
 * Sheet), plus the one case a plain link can't handle inside it — an entry
 * that points at a section of the page already showing (`/#buy` on `/`).
 * That is a same-document hash change, so nothing navigates: the menu
 * would stay open and its focus trap would keep focus from the target.
 * Such a click closes the menu instead, and once the menu has closed (in
 * place of returning focus to the menu button) the target is scrolled to,
 * focused, and put in the URL — what following the link would have done.
 * Every other entry navigates normally; the Sheet closes as it goes.
 */

import { type MouseEvent, useCallback, useRef, useState } from 'react';

export interface MobileMenu {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onEntryClick: (event: MouseEvent<HTMLAnchorElement>, href: string) => void;
  readonly onCloseAutoFocus: (event: Event) => void;
}

/** The element id an href points at on the page already showing, if any. */
export const samePageTargetId = (
  href: string,
  location: { readonly pathname: string; readonly origin: string },
): string | null => {
  const url = new URL(href, location.origin);
  if (url.origin !== location.origin || url.pathname !== location.pathname) {
    return null;
  }
  return url.hash.length > 1 ? decodeURIComponent(url.hash.slice(1)) : null;
};

const isPlainClick = (event: MouseEvent<HTMLAnchorElement>): boolean =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey;

/** Scroll to (honouring its scroll margin), focus, and record the target. */
export const revealTarget = (id: string): boolean => {
  const target = document.getElementById(id);
  if (target === null) {
    return false;
  }
  if (window.location.hash !== `#${id}`) {
    window.history.pushState(window.history.state, '', `#${id}`);
  }
  target.scrollIntoView({ block: 'start' });
  target.focus({ preventScroll: true });
  return true;
};

const takeOverSamePageClick = (
  event: MouseEvent<HTMLAnchorElement>,
  href: string,
  pendingTarget: { current: string | null },
  setOpen: (open: boolean) => void,
): void => {
  const id = samePageTargetId(href, window.location);
  if (id === null || !isPlainClick(event)) {
    return;
  }
  event.preventDefault();
  pendingTarget.current = id;
  setOpen(false);
};

const focusPendingTarget = (event: Event, pendingTarget: { current: string | null }) => {
  const id = pendingTarget.current;
  pendingTarget.current = null;
  if (id !== null && revealTarget(id)) {
    event.preventDefault(); // focus goes to the target, not the menu button
  }
};

export const useMobileMenu = (): MobileMenu => {
  const [open, setOpen] = useState(false);
  const pendingTarget = useRef<string | null>(null);
  const onEntryClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, href: string) =>
      takeOverSamePageClick(event, href, pendingTarget, setOpen),
    [],
  );
  const onCloseAutoFocus = useCallback(
    (event: Event) => focusPendingTarget(event, pendingTarget),
    [],
  );
  return { open, onOpenChange: setOpen, onEntryClick, onCloseAutoFocus };
};
