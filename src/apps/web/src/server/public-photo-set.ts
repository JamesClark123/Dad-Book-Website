/**
 * Batched photo reads for the public pages: every photo a page shows is
 * loaded in ONE parallel round trip (status/alt text + all versions), and
 * the responsive/share images are then built from that set without further
 * queries. T052: with `adminPreview`, a photo not publicly visible NOW is
 * addressed through the admin-only route, so an admin's pre-launch preview
 * never renders 404 images.
 */

import {
  type Db,
  listVersionsForPhotos,
  type PhotoSummary,
  readPhotoSummaries,
  type VersionListing,
} from '@tms/main-postgres';
import { adminPhotoPath, publicPhotoPath } from './photo-urls.js';
import { isPhotoPublic } from './photo-visibility.js';
import type { ResponsiveImage, ShareImage } from './public-images.js';
import type { Singletons } from './request-singletons.js';

const WEBP_RUNGS: readonly string[] = ['w320', 'w640', 'w960', 'w1440', 'w2048'];

export interface PhotoSet {
  readonly summaries: ReadonlyMap<string, PhotoSummary>;
  readonly versions: ReadonlyMap<string, readonly VersionListing[]>;
}

/** What a page needs to turn photo ids into image data. */
export interface PhotoReads {
  readonly set: PhotoSet;
  readonly singletons: Singletons;
  readonly adminPreview: boolean;
}

export const loadPhotoSet = async (
  db: Db,
  photoIds: readonly unknown[],
): Promise<PhotoSet> => {
  // jsonb about-photo entries are unchecked here: keep only string ids.
  const ids = [...new Set(photoIds.filter((id): id is string => typeof id === 'string'))];
  const [summaries, versions] = await Promise.all([
    readPhotoSummaries(db, ids),
    listVersionsForPhotos(db, ids),
  ]);
  return { summaries, versions };
};

export const publicVersion = (
  set: PhotoSet,
  photoId: string,
  variant: string,
): VersionListing | null =>
  set.versions
    .get(photoId)
    ?.find((version) => version.variant === variant && version.isPublic) ?? null;

export type PhotoPath = typeof publicPhotoPath;

export const photoPathFor = (
  singletons: Singletons,
  photoId: string,
  adminPreview: boolean,
): PhotoPath =>
  adminPreview && !isPhotoPublic(singletons, photoId) ? adminPhotoPath : publicPhotoPath;

const webpRungs = (set: PhotoSet, photoId: string): VersionListing[] =>
  (set.versions.get(photoId) ?? [])
    .filter((version) => version.isPublic && WEBP_RUNGS.includes(version.variant))
    .sort((a, b) => a.width - b.width);

export const responsiveImageOf = (
  reads: PhotoReads,
  photoId: string | null,
  sizes: string,
): ResponsiveImage | null => {
  if (photoId === null) {
    return null;
  }
  const summary = reads.set.summaries.get(photoId);
  const fallback = publicVersion(reads.set, photoId, 'jpeg1440');
  if (summary?.status !== 'ready' || fallback === null) {
    return null;
  }
  const buildPath = photoPathFor(reads.singletons, photoId, reads.adminPreview);
  return {
    src: buildPath(photoId, fallback),
    srcSet: webpRungs(reads.set, photoId)
      .map((version) => `${buildPath(photoId, version)} ${version.width}w`)
      .join(', '),
    sizes,
    width: fallback.width,
    height: fallback.height,
    alt: summary.altText ?? '',
  };
};

/** The first candidate with a public `share` variant (FR-011b fallbacks). */
export const shareImageOf = (
  set: PhotoSet,
  publicOrigin: string,
  candidates: readonly (string | null)[],
): ShareImage | null => {
  for (const photoId of candidates) {
    const share = photoId === null ? null : publicVersion(set, photoId, 'share');
    if (photoId !== null && share !== null) {
      return {
        url: `${publicOrigin}${publicPhotoPath(photoId, share)}`,
        width: share.width,
        height: share.height,
      };
    }
  }
  return null;
};
