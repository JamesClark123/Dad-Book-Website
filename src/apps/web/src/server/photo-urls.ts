/**
 * Content-addressed public photo URLs (research R9):
 * `/images/:photoId/:variant-:hash.:ext`. The hash in the URL must match the
 * version row at read time, so a replaced variant's stale URL misses. The
 * admin-only form (`/admin/photos/...`) serves photos visitors can't
 * currently see (FR-014a).
 */

import type { VersionListing } from '@tms/main-postgres';

const EXTENSIONS: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/avif': 'avif',
};

export const extensionFor = (contentType: string): string =>
  EXTENSIONS[contentType] ?? 'bin';

export const publicPhotoPath = (photoId: string, version: VersionListing): string =>
  `/images/${photoId}/${version.variant}-${version.contentHash}.${extensionFor(version.contentType)}`;

export const adminPhotoPath = (photoId: string, version: VersionListing): string =>
  `/admin/photos/${photoId}/${version.variant}-${version.contentHash}.${extensionFor(version.contentType)}`;

export interface ParsedVariantFile {
  readonly variant: string;
  readonly contentHash: string;
  readonly extension: string;
}

/** Parses `:variant-:hash.:ext`; null when the shape doesn't match. */
export const parseVariantFile = (file: string): ParsedVariantFile | null => {
  const match = /^([a-z0-9]+)-([0-9a-f]+)\.([a-z0-9]+)$/.exec(file);
  if (match === null) {
    return null;
  }
  // The three groups are non-optional in the pattern, so a match has them.
  return {
    variant: match[1] as string,
    contentHash: match[2] as string,
    extension: match[3] as string,
  };
};

/** Route params feed uuid casts; a malformed id must be a 404, not a 500. */
export const isUuid = (value: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
