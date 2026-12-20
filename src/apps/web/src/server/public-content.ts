/**
 * Public-content readers (T025; research R17). Every reader of launched
 * content takes a `FullViewGrant`, which only the gate constructs and only
 * for the `full` decision — so a `_site` child loader without a grant can
 * read nothing, and holding-page hydration payloads carry nothing the
 * holding page doesn't show (FR-014a, FR-011c). `readHoldingView` is the
 * deliberate exception: it returns exactly what the holding page shows.
 * The readers work from the request's singletons (request-singletons.ts)
 * and load each page's photos in one batch (public-photo-set.ts).
 */

import { type BioKind, isEmptyBio, parseBio, renderBioHtml } from '@tms/domain';
import {
  type AboutPhoto,
  type Db,
  listVersions,
  type RetailerLink,
  type SocialLink,
} from '@tms/main-postgres';
import type { FullViewGrant } from './gate-decision.js';
import { isPhotoPublic } from './photo-visibility.js';
import {
  HEADSHOT_SIZES,
  HERO_COVER_SIZES,
  type ResponsiveImage,
  type ShareImage,
} from './public-images.js';
import {
  loadPhotoSet,
  type PhotoReads,
  photoPathFor,
  responsiveImageOf,
  shareImageOf,
} from './public-photo-set.js';
import { readSingletons, type Singletons } from './request-singletons.js';

export type { ResponsiveImage, ShareImage } from './public-images.js';
export { HEADSHOT_SIZES, HERO_COVER_SIZES } from './public-images.js';

/** What every public reader works from: one request's reads. */
export interface PublicRead {
  readonly db: Db;
  readonly singletons: Singletons;
  /** T052: an admin preview addresses not-yet-public photos via /admin. */
  readonly adminPreview: boolean;
}

const textOrNull = (value: string | null): string | null => {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

export interface HoldingView {
  readonly authorName: string | null;
}

/** The narrow holding-page reader: author name and nothing else. */
export const readHoldingView = ({ profile }: Singletons): HoldingView => ({
  authorName: textOrNull(profile.name),
});

export interface ChromeImage {
  readonly src: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
}

export interface SiteChrome {
  readonly authorName: string | null;
  /** FR-002a: zero retailers → no "Buy the Book" nav entry anywhere. */
  readonly hasRetailerLinks: boolean;
  readonly logo: ChromeImage | null;
  readonly copyrightLine: string | null;
  readonly contactEmail: string | null;
  readonly socialLinks: readonly SocialLink[];
  readonly newsletterUrl: string | null;
}

const chromeLogo = async (
  read: PublicRead,
  altText: string,
): Promise<ChromeImage | null> => {
  const logoPhotoId = read.singletons.settings.logoPhotoId;
  if (logoPhotoId === null) {
    return null;
  }
  const version = (await listVersions(read.db, logoPhotoId)).find(
    (candidate) => candidate.variant === 'w320' && candidate.isPublic,
  );
  if (version === undefined) {
    return null;
  }
  const buildPath = photoPathFor(read.singletons, logoPhotoId, read.adminPreview);
  return {
    src: buildPath(logoPhotoId, version),
    alt: altText,
    width: version.width,
    height: version.height,
  };
};

/** Header/footer chrome (T040–T042), readable only with the grant. */
export const readSiteChrome = async (
  _grant: FullViewGrant,
  read: PublicRead,
): Promise<SiteChrome> => {
  const { settings, profile, book } = read.singletons;
  const authorName = textOrNull(profile.name);
  // The jsonb columns infer as unknown from the schema; their writers
  // validate the shapes (content.ts), so the reads narrow by cast.
  const retailerLinks = book.retailerLinks as readonly RetailerLink[];
  return {
    authorName,
    hasRetailerLinks: retailerLinks.length > 0,
    logo: await chromeLogo(read, authorName ?? 'Site logo'),
    copyrightLine: textOrNull(settings.copyrightLine),
    contactEmail: textOrNull(settings.contactEmail),
    socialLinks: settings.socialLinks as readonly SocialLink[],
    newsletterUrl: textOrNull(settings.newsletterUrl),
  };
};

export interface PageMeta {
  readonly title: string | null;
  readonly description: string | null;
  readonly shareImage: ShareImage | null;
}

/** How wide the author headshot and About photos render (`sizes`). */
export const ABOUT_PHOTO_SIZES = '(min-width: 768px) 320px, 90vw';

const bioHtmlOrNull = (kind: BioKind, json: unknown): string | null =>
  isEmptyBio(kind, json) ? null : renderBioHtml(kind, json);

const bioTextOrNull = (kind: BioKind, json: unknown): string | null => {
  const parsed = parseBio(kind, json);
  if (!parsed.ok) {
    return null;
  }
  const text = parsed.doc.textContent.trim();
  return text === '' ? null : text;
};

export interface AuthorSection {
  readonly name: string | null;
  readonly headshot: ResponsiveImage | null;
  readonly shortBioHtml: string | null;
}

const authorSectionOf = (reads: PhotoReads): AuthorSection => {
  const { profile } = reads.singletons;
  return {
    name: textOrNull(profile.name),
    headshot: responsiveImageOf(reads, profile.headshotPhotoId, HEADSHOT_SIZES),
    shortBioHtml: bioHtmlOrNull('short-bio', profile.shortBio),
  };
};

export interface HomeView {
  readonly title: string | null;
  readonly subtitle: string | null;
  readonly blurb: string | null;
  readonly retailerLinks: readonly RetailerLink[];
  readonly cover: ResponsiveImage | null;
  readonly author: AuthorSection;
  readonly meta: PageMeta;
}

/** The Home hero + head data (FR-001, FR-002, FR-011b), grant-gated. */
export const readHomeView = async (
  _grant: FullViewGrant,
  read: PublicRead,
  publicOrigin: string,
): Promise<HomeView> => {
  const { settings, profile, book } = read.singletons;
  const set = await loadPhotoSet(read.db, [
    book.coverPhotoId,
    profile.headshotPhotoId,
    settings.homeSharePhotoId,
  ]);
  const reads: PhotoReads = { ...read, set };
  const title = textOrNull(book.title);
  const blurb = textOrNull(book.blurb);
  return {
    title,
    subtitle: textOrNull(book.subtitle),
    blurb,
    retailerLinks: book.retailerLinks as readonly RetailerLink[],
    cover: responsiveImageOf(reads, book.coverPhotoId, HERO_COVER_SIZES),
    author: authorSectionOf(reads),
    meta: {
      // FR-011b fallback chains (admin value first).
      title: textOrNull(settings.homeTitle) ?? title,
      description: textOrNull(settings.homeShareDescription) ?? blurb,
      shareImage: shareImageOf(set, publicOrigin, [
        settings.homeSharePhotoId,
        book.coverPhotoId,
      ]),
    },
  };
};

/**
 * Per-request public visibility for `/images/*` (FR-014a, research R9): one
 * parallel read of the singletons, then the pure check in
 * photo-visibility.ts. Before launch only the site icon's `icon` variant is
 * visible; `variant` omitted means a non-icon variant.
 */
export const publicPhotoVisibility = async (
  db: Db,
  photoId: string,
  variant?: string,
): Promise<boolean> => isPhotoPublic(await readSingletons(db), photoId, variant);

export interface AboutPhotoView {
  readonly image: ResponsiveImage;
  readonly caption: string | null;
}

export interface AboutView {
  readonly name: string | null;
  readonly fullBioHtml: string | null;
  readonly photos: readonly AboutPhotoView[];
  readonly meta: PageMeta;
}

const aboutPhotoViews = (
  reads: PhotoReads,
  aboutPhotos: readonly AboutPhoto[],
): AboutPhotoView[] =>
  aboutPhotos.flatMap((entry) => {
    const image = responsiveImageOf(reads, entry.photoId, ABOUT_PHOTO_SIZES);
    return image === null ? [] : [{ image, caption: textOrNull(entry.caption ?? null) }];
  });

/** The About page data (FR-004, FR-005, FR-011b), grant-gated. */
export const readAboutView = async (
  _grant: FullViewGrant,
  read: PublicRead,
  publicOrigin: string,
): Promise<AboutView> => {
  const { settings, profile, book } = read.singletons;
  const aboutPhotos = profile.aboutPhotos as readonly AboutPhoto[];
  const set = await loadPhotoSet(read.db, [
    ...aboutPhotos.map((entry) => entry.photoId),
    settings.aboutSharePhotoId,
    profile.headshotPhotoId,
    book.coverPhotoId,
  ]);
  const name = textOrNull(profile.name);
  return {
    name,
    fullBioHtml: bioHtmlOrNull('full-bio', profile.fullBio),
    photos: aboutPhotoViews({ ...read, set }, aboutPhotos),
    meta: {
      // FR-011b fallback chains: About title → author name; description →
      // the short bio's text; share image → headshot, then cover.
      title: textOrNull(settings.aboutTitle) ?? name,
      description:
        textOrNull(settings.aboutShareDescription) ??
        bioTextOrNull('short-bio', profile.shortBio),
      shareImage: shareImageOf(set, publicOrigin, [
        settings.aboutSharePhotoId,
        profile.headshotPhotoId,
        book.coverPhotoId,
      ]),
    },
  };
};
