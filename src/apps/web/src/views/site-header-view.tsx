/**
 * SiteHeaderView: the site-wide header (FR-006, FR-007) on every public
 * page, fed only by the layout loader's `full`-decision chrome.
 * - Left: the logo when one is set, otherwise the author's name, linking
 *   Home. Nav: Home, About, and Buy the Book (`/#buy`) — the buy item is
 *   hidden entirely when no retailer links exist (FR-002a).
 * - Below `sm`, the nav collapses into a Sheet menu whose focus trap,
 *   Escape-to-close, and focus return come from the Sheet primitive
 *   (FR-010b). Choosing an entry closes the menu and navigates; an entry
 *   for a section of the page already showing ("Buy the Book" on `/`)
 *   closes it and then scrolls to and focuses that section (FR-008),
 *   which a same-document hash change alone would not (useMobileMenu).
 * - Sticky, so "Buy the Book" is always reachable; the hero's `#buy` target
 *   carries scroll margin so the buttons land fully visible (FR-008).
 * - Internal navigation is plain anchors: the site is server-rendered per
 *   request and pages are routing-agnostic (react-routing skill §2).
 */

import {
  Button,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@tms/components-react';
import { MenuIcon } from 'lucide-react';
import { useMobileMenu } from '../hooks/use-mobile-menu.js';
import type { SiteChrome } from '../server/public-content.js';

export interface SiteHeaderViewProps {
  readonly chrome: Pick<SiteChrome, 'authorName' | 'logo' | 'hasRetailerLinks'>;
}

interface NavEntry {
  readonly label: string;
  readonly href: string;
}

const navEntries = (hasRetailerLinks: boolean): readonly NavEntry[] => [
  { label: 'Home', href: '/' },
  { label: 'About', href: '/about' },
  ...(hasRetailerLinks ? [{ label: 'Buy the Book', href: '/#buy' }] : []),
];

const HomeLink = ({ chrome }: SiteHeaderViewProps) =>
  chrome.logo !== null ? (
    <a href="/" className="flex items-center">
      <img
        src={chrome.logo.src}
        alt={chrome.logo.alt}
        width={chrome.logo.width}
        height={chrome.logo.height}
        className="h-10 w-auto"
      />
    </a>
  ) : (
    <a
      href="/"
      className="font-serif text-primary text-xl underline-offset-4 hover:underline"
    >
      {chrome.authorName ?? 'Home'}
    </a>
  );

const MobileMenuView = ({ entries }: { readonly entries: readonly NavEntry[] }) => {
  const menu = useMobileMenu();
  return (
    <Sheet open={menu.open} onOpenChange={menu.onOpenChange}>
      <SheetTrigger asChild>
        <Button variant="outline" size="icon" aria-label="Open menu">
          <MenuIcon />
        </Button>
      </SheetTrigger>
      <SheetContent side="right" onCloseAutoFocus={menu.onCloseAutoFocus}>
        <SheetHeader>
          <SheetTitle>Menu</SheetTitle>
          <SheetDescription className="sr-only">Site navigation</SheetDescription>
        </SheetHeader>
        <nav aria-label="Site" className="flex flex-col gap-4">
          {entries.map((entry) => (
            <SheetClose key={entry.href} asChild>
              <a
                href={entry.href}
                onClick={(event) => menu.onEntryClick(event, entry.href)}
                className="text-foreground text-lg underline-offset-4 hover:text-primary hover:underline"
              >
                {entry.label}
              </a>
            </SheetClose>
          ))}
        </nav>
      </SheetContent>
    </Sheet>
  );
};

export const SiteHeaderView = ({ chrome }: SiteHeaderViewProps) => {
  const entries = navEntries(chrome.hasRetailerLinks);
  return (
    <header className="sticky top-0 z-40 border-border border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4">
        <HomeLink chrome={chrome} />
        <nav aria-label="Site" className="hidden items-center gap-6 sm:flex">
          {entries.map((entry) => (
            <a
              key={entry.href}
              href={entry.href}
              className="text-foreground text-sm underline-offset-4 hover:text-primary hover:underline"
            >
              {entry.label}
            </a>
          ))}
        </nav>
        <div className="sm:hidden">
          <MobileMenuView entries={entries} />
        </div>
      </div>
    </header>
  );
};
