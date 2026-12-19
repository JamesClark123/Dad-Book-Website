/**
 * InAppLink: an anchor to another page of this app that stays
 * routing-agnostic. It always renders a real `href`, so server rendering,
 * no-JS, middle-click and "open in new tab" work as for any link. A plain
 * left click (no modifier keys, not already handled) is handed to
 * `onNavigate(href)` instead, which the route turns into a client-side
 * navigation — the document, and the module-level upload queue, survive.
 * Without `onNavigate` it is a plain anchor.
 */

import type { MouseEvent, ReactNode } from 'react';

export type NavigateIntent = (href: string) => void;

export interface InAppLinkProps {
  readonly href: string;
  readonly onNavigate?: NavigateIntent;
  readonly className?: string;
  readonly children: ReactNode;
}

const isPlainLeftClick = (event: MouseEvent<HTMLAnchorElement>): boolean =>
  event.button === 0 &&
  !event.defaultPrevented &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey;

const followInApp = (
  event: MouseEvent<HTMLAnchorElement>,
  href: string,
  onNavigate: NavigateIntent | undefined,
): void => {
  if (onNavigate === undefined || !isPlainLeftClick(event)) {
    return;
  }
  event.preventDefault();
  onNavigate(href);
};

export const InAppLink = ({ href, onNavigate, className, children }: InAppLinkProps) => (
  <a
    href={href}
    className={className}
    onClick={(event) => followInApp(event, href, onNavigate)}
  >
    {children}
  </a>
);
