/**
 * HoldingPage: what a visitor sees while the site is not live (FR-011c).
 * - Pre-first-launch (`unavailable: false`): the author's name when set and
 *   a "coming soon" line; the route layer adds noindex signals.
 * - Switched off after launch (`unavailable: true`): a "temporarily
 *   unavailable" line; the route layer serves it as 503 + Retry-After.
 * - Shows nothing else: no contact email, no social links, no book data
 *   (FR-014a) — the page is the whole allowed surface.
 */

export interface HoldingPageProps {
  readonly authorName: string | null;
  readonly unavailable: boolean;
}

export const HoldingPage = ({ authorName, unavailable }: HoldingPageProps) => (
  <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
    {authorName !== null && (
      <h1 className="font-serif text-4xl text-primary">{authorName}</h1>
    )}
    <p className="text-lg text-muted-foreground">
      {unavailable
        ? 'This site is temporarily unavailable. Please check back soon.'
        : 'Something new is coming soon.'}
    </p>
  </main>
);
