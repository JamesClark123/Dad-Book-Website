/**
 * AboutPage: the full biography (FR-004) with the About photos alongside
 * (FR-005) — captions under each, alt text on each, and a clean text-only
 * layout when no photos are configured (FR-011e).
 * - Photos are keyed by position and image, so a photo listed twice (the
 *   editor refuses it, but stored data may predate that) still renders.
 * - The bio HTML comes pre-rendered from the server's allowlist renderer
 *   (research R10); this page never touches raw user input.
 */

import type { AboutPhotoView, ResponsiveImage } from '../../server/public-content.js';
import { AdminPlaceholderView } from '../../views/admin-placeholder-view.js';

export interface AboutPageProps {
  readonly name: string | null;
  readonly fullBioHtml: string | null;
  readonly photos: readonly AboutPhotoView[];
  /** T052: show admin-only "not set" markers for missing launch content. */
  readonly adminPreview?: boolean;
}

const AboutPhotoFigure = ({
  image,
  caption,
}: {
  readonly image: ResponsiveImage;
  readonly caption: string | null;
}) => (
  <figure className="flex flex-col gap-2">
    <img
      src={image.src}
      srcSet={image.srcSet}
      sizes={image.sizes}
      width={image.width}
      height={image.height}
      alt={image.alt}
      loading="lazy"
      decoding="async"
      className="h-auto w-full rounded-md"
    />
    {caption !== null && (
      <figcaption className="text-muted-foreground text-sm">{caption}</figcaption>
    )}
  </figure>
);

export const AboutPage = ({
  name,
  fullBioHtml,
  photos,
  adminPreview = false,
}: AboutPageProps) => (
  <main className="mx-auto w-full max-w-5xl px-4 py-12">
    <h1 className="mb-8 font-serif text-4xl text-primary">
      {name === null ? 'About the author' : `About ${name}`}
    </h1>
    <div
      className={
        photos.length > 0
          ? 'flex flex-col gap-10 md:flex-row md:items-start'
          : 'flex flex-col'
      }
    >
      {fullBioHtml === null && adminPreview && (
        <AdminPlaceholderView label="Full biography" />
      )}
      {fullBioHtml !== null && (
        <div
          className="min-w-0 max-w-prose flex-1 text-foreground leading-relaxed [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mt-8 [&_h2]:font-serif [&_h2]:text-2xl [&_h2]:text-primary [&_h3]:mt-6 [&_h3]:font-serif [&_h3]:text-xl [&_li]:ml-6 [&_ol]:list-decimal [&_p]:mt-4 [&_ul]:list-disc [&_p:first-child]:mt-0"
          // The server's allowlist renderer produced this (research R10).
          // biome-ignore lint/security/noDangerouslySetInnerHtml: validated ProseMirror JSON through the escaping allowlist renderer (T010)
          dangerouslySetInnerHTML={{ __html: fullBioHtml }}
        />
      )}
      {photos.length > 0 && (
        <aside aria-label="Photos" className="flex w-full flex-col gap-6 md:w-80">
          {photos.map((photo, index) => (
            <AboutPhotoFigure
              // Position + image: unique even if a photo were listed twice.
              key={`${String(index)}-${photo.image.src}`}
              image={photo.image}
              caption={photo.caption}
            />
          ))}
        </aside>
      )}
    </div>
  </main>
);
