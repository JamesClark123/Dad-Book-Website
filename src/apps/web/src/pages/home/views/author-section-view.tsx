/**
 * AuthorSectionView: the Home author teaser (FR-003) — headshot, the short
 * bio (pre-rendered by the server's allowlist renderer, T010), and a "Read
 * more" link to the About page.
 * - Internal navigation is a plain anchor: pages are routing-agnostic
 *   (react-routing skill §2) and the site is server-rendered per request.
 * - Renders nothing at all when no part is set (FR-011e).
 */

import type { ResponsiveImage } from '../../../server/public-content.js';
import { AdminPlaceholderView } from '../../../views/admin-placeholder-view.js';

export interface AuthorSectionViewProps {
  readonly name: string | null;
  readonly headshot: ResponsiveImage | null;
  /** Sanitized HTML from the allowlist renderer — never raw user input. */
  readonly shortBioHtml: string | null;
  /** T052: show admin-only "not set" markers for missing launch content. */
  readonly adminPreview?: boolean;
}

export const AuthorSectionView = ({
  name,
  headshot,
  shortBioHtml,
  adminPreview = false,
}: AuthorSectionViewProps) => {
  if (name === null && headshot === null && shortBioHtml === null && !adminPreview) {
    return null;
  }
  return (
    <section
      aria-label="About the author"
      className="mx-auto flex w-full max-w-5xl flex-col items-center gap-6 px-4 py-12 sm:flex-row sm:items-start sm:gap-10"
    >
      {headshot === null && adminPreview && <AdminPlaceholderView label="Headshot" />}
      {headshot !== null && (
        <img
          src={headshot.src}
          srcSet={headshot.srcSet}
          sizes={headshot.sizes}
          width={headshot.width}
          height={headshot.height}
          alt={headshot.alt}
          loading="lazy"
          decoding="async"
          className="h-auto w-[60vw] max-w-60 shrink-0 rounded-full object-cover sm:w-64"
        />
      )}
      <div className="flex flex-col items-center gap-3 text-center sm:items-start sm:text-left">
        {name !== null && <h2 className="font-serif text-3xl text-primary">{name}</h2>}
        {name === null && adminPreview && <AdminPlaceholderView label="Author name" />}
        {shortBioHtml !== null && (
          <div
            className="max-w-prose text-foreground leading-relaxed [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4"
            // The server's allowlist renderer produced this (research R10).
            // biome-ignore lint/security/noDangerouslySetInnerHtml: validated ProseMirror JSON through the escaping allowlist renderer (T010)
            dangerouslySetInnerHTML={{ __html: shortBioHtml }}
          />
        )}
        {shortBioHtml === null && adminPreview && (
          <AdminPlaceholderView label="Short bio" />
        )}
        <a
          className="font-medium text-primary underline-offset-4 hover:underline"
          href="/about"
        >
          Read more about the author
        </a>
      </div>
    </section>
  );
};
