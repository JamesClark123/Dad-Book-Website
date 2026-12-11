/**
 * Read paths for serving photos: the ONLY readers of `photo_blob`
 * (data-model.md), plus a batched status/alt-text read for pages that show
 * several photos. The content hash must match the version row, so a stale
 * URL can't read a replaced variant; the public reader also demands
 * `is_public`, so no future variant name can leak through `/images/*`
 * (FR-011a, FR-014a).
 */

import { and, eq, inArray, type SQL } from 'drizzle-orm';
import type { Db } from './client.js';
import type { PhotoListing } from './photos.js';
import { photo, photoBlob, photoVersion } from './schema/index.js';
import type { Variant } from './variant.js';

export interface VariantBytes {
  readonly contentType: string;
  readonly bytes: Buffer;
}

const selectVariantBytes = async (
  db: Db,
  where: SQL | undefined,
): Promise<VariantBytes | null> => {
  const [row] = await db
    .select({ contentType: photoVersion.contentType, bytes: photoBlob.bytes })
    .from(photoVersion)
    .innerJoin(
      photoBlob,
      and(
        eq(photoBlob.photoId, photoVersion.photoId),
        eq(photoBlob.variant, photoVersion.variant),
      ),
    )
    .where(where);
  return row ?? null;
};

const versionMatches = (photoId: string, variant: Variant, contentHash: string) =>
  and(
    eq(photoVersion.photoId, photoId),
    eq(photoVersion.variant, variant),
    eq(photoVersion.contentHash, contentHash),
  );

/** Any stored variant by content hash (the admin-only image route). */
export const readVariantBytes = async (
  db: Db,
  photoId: string,
  variant: Variant,
  contentHash: string,
): Promise<VariantBytes | null> =>
  selectVariantBytes(db, versionMatches(photoId, variant, contentHash));

/** The public read path: as `readVariantBytes`, but only `is_public` rows. */
export const readPublicVariantBytes = async (
  db: Db,
  photoId: string,
  variant: Variant,
  contentHash: string,
): Promise<VariantBytes | null> =>
  selectVariantBytes(
    db,
    and(versionMatches(photoId, variant, contentHash), eq(photoVersion.isPublic, true)),
  );

export type PhotoSummary = Pick<PhotoListing, 'id' | 'status' | 'altText'>;

/** One query for several photos' status and alt text (public page reads). */
export const readPhotoSummaries = async (
  db: Db,
  photoIds: readonly string[],
): Promise<ReadonlyMap<string, PhotoSummary>> => {
  if (photoIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({ id: photo.id, status: photo.status, altText: photo.altText })
    .from(photo)
    .where(inArray(photo.id, [...photoIds]));
  return new Map(rows.map((row) => [row.id, row]));
};
