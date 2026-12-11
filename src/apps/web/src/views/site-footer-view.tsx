/**
 * SiteFooterView: the site-wide footer (FR-009) on every public page, fed
 * only by the layout loader's `full`-decision chrome.
 * - Repeats the nav, with Buy the Book hidden when no retailer links exist
 *   (FR-002a covers the footer too).
 * - Contact: a `mailto:` link whose visible text IS the address (FR-009);
 *   platform-iconed social links (FR-017c) and the newsletter link open
 *   separately with a screen-reader notice (FR-010b).
 * - Copyright: the configured line, or `© <year> <author name>` when unset;
 *   `year` comes from the server (the `_site` loader) so server and client
 *   render the same year and can't hydrate-mismatch around New Year.
 * - Every unconfigured item is omitted entirely (FR-011e).
 */

import type { SocialLink } from '@tms/main-postgres';
import type { SiteChrome } from '../server/public-content.js';
import { SOCIAL_PLATFORM_NAMES, SocialIcon, type SocialPlatform } from './social-icon.js';

export interface SiteFooterViewProps {
  readonly chrome: SiteChrome;
  /** The copyright year, computed once on the server (`_site` loader). */
  readonly year: number;
}

const FooterSocialLink = ({ link }: { readonly link: SocialLink }) => (
  <a
    href={link.url}
    target="_blank"
    rel="noopener noreferrer"
    className="text-muted-foreground transition-colors hover:text-primary"
  >
    <SocialIcon platform={link.platform as SocialPlatform} />
    <span className="sr-only">{socialLabel(link.platform)} (opens in a new tab)</span>
  </a>
);

/** The accessible platform label, falling back to the raw platform key. */
export const socialLabel = (platform: string): string =>
  SOCIAL_PLATFORM_NAMES[platform as SocialPlatform] ?? platform;

/** `© <year> <author name>` when no copyright line is configured. */
export const copyrightFallback = (authorName: string | null, year: number): string =>
  `© ${year}${authorName === null ? '' : ` ${authorName}`}`;

export const SiteFooterView = ({ chrome, year }: SiteFooterViewProps) => {
  const copyright = chrome.copyrightLine ?? copyrightFallback(chrome.authorName, year);
  return (
    <footer className="border-border border-t">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10">
        <nav aria-label="Footer" className="flex flex-wrap gap-6">
          <a className="text-sm underline-offset-4 hover:underline" href="/">
            Home
          </a>
          <a className="text-sm underline-offset-4 hover:underline" href="/about">
            About
          </a>
          {chrome.hasRetailerLinks && (
            <a className="text-sm underline-offset-4 hover:underline" href="/#buy">
              Buy the Book
            </a>
          )}
        </nav>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-2">
            {chrome.contactEmail !== null && (
              <a
                className="text-muted-foreground text-sm underline-offset-4 hover:text-primary hover:underline"
                href={`mailto:${chrome.contactEmail}`}
              >
                {chrome.contactEmail}
              </a>
            )}
            {chrome.newsletterUrl !== null && (
              <a
                className="text-muted-foreground text-sm underline underline-offset-4 hover:text-primary"
                href={chrome.newsletterUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Join the newsletter
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            )}
          </div>
          {chrome.socialLinks.length > 0 && (
            <div className="flex items-center gap-4">
              {chrome.socialLinks.map((link) => (
                <FooterSocialLink key={link.platform} link={link} />
              ))}
            </div>
          )}
        </div>
        <p className="text-muted-foreground text-sm">{copyright}</p>
      </div>
    </footer>
  );
};
