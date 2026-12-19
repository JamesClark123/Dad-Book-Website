/**
 * HeroView: the Home hero that sells the book (FR-001, FR-002).
 * - Cover renders as an eager `<img fetchpriority="high">` with
 *   `srcset`/`sizes` over the WebP rungs and explicit width/height, so it
 *   is the LCP with no layout shift (SC-007).
 * - One buy button per CONFIGURED retailer link, each opening separately
 *   with a screen-reader "(opens in a new tab)" notice (FR-010b); zero
 *   links → no buy area at all (FR-002a).
 * - The buy area carries `id="buy"` with `tabIndex={-1}` and scroll margin,
 *   so `#buy` navigation lands it fully visible and focused (FR-008).
 * - Renders only what is set: no empty subtitle/blurb elements (FR-011e).
 */

import { Button } from '@tms/components-react';
import type { ResponsiveImage } from '../../../server/public-content.js';
import { AdminPlaceholderView } from '../../../views/admin-placeholder-view.js';

export interface HeroRetailerLink {
  readonly name: string;
  readonly url: string;
}

export interface HeroViewProps {
  readonly title: string | null;
  readonly subtitle: string | null;
  readonly blurb: string | null;
  readonly cover: ResponsiveImage | null;
  readonly retailerLinks: readonly HeroRetailerLink[];
  /** T052: show admin-only "not set" markers for missing launch content. */
  readonly adminPreview?: boolean;
}

export const HeroView = ({
  title,
  subtitle,
  blurb,
  cover,
  retailerLinks,
  adminPreview = false,
}: HeroViewProps) => (
  <section
    aria-label="The book"
    className="mx-auto flex w-full max-w-5xl flex-col items-center gap-8 px-4 py-12 sm:flex-row sm:items-start sm:gap-12 lg:py-20"
  >
    {cover === null && adminPreview && <AdminPlaceholderView label="Cover photo" />}
    {cover !== null && (
      <img
        src={cover.src}
        srcSet={cover.srcSet}
        sizes={cover.sizes}
        width={cover.width}
        height={cover.height}
        alt={cover.alt}
        loading="eager"
        fetchPriority="high"
        decoding="async"
        className="h-auto w-[85vw] max-w-xs shrink-0 rounded-md shadow-lg sm:w-1/2 lg:w-[420px] lg:max-w-none"
      />
    )}
    <div className="flex flex-col items-center gap-4 text-center sm:items-start sm:text-left">
      {title !== null && (
        <h1 className="font-serif text-4xl text-primary lg:text-5xl">{title}</h1>
      )}
      {title === null && adminPreview && <AdminPlaceholderView label="Book title" />}
      {subtitle !== null && <p className="text-muted-foreground text-xl">{subtitle}</p>}
      {blurb !== null && (
        <p className="max-w-prose text-base text-foreground leading-relaxed">{blurb}</p>
      )}
      {blurb === null && adminPreview && <AdminPlaceholderView label="Blurb" />}
      {retailerLinks.length === 0 && adminPreview && (
        <AdminPlaceholderView label="Retailer buy links" />
      )}
      {retailerLinks.length > 0 && (
        <section
          id="buy"
          tabIndex={-1}
          aria-label="Buy the book"
          className="mt-2 flex scroll-mt-24 flex-wrap justify-center gap-3 outline-none sm:justify-start"
        >
          {retailerLinks.map((link) => (
            <Button key={link.url} size="lg" asChild>
              <a href={link.url} target="_blank" rel="noopener noreferrer">
                {link.name}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </Button>
          ))}
        </section>
      )}
    </div>
  </section>
);
