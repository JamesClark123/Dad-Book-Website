/**
 * Photo repository (T019; data-model.md photo transitions): the committed
 * `processing` row, the conditional `ready` flip that stores every byte in
 * one transaction, the conditional failure write, the staleness sweep that
 * skips the pool's live ids, single-transaction removal with the in-use
 * check for every status, and the `remove_failed` marking protocol (the
 * `photo_blob` readers live in photo-reads.ts). Every metadata
 * query uses explicit column projection so no query can load megabytes by
 * accident.
 */

import { and, asc, eq, inArray, sql as rawSql } from 'drizzle-orm';
import type { Db } from './client.js';
import { usesOf } from './photo-usage.js';
import { photo, photoBlob, photoVersion } from './schema/index.js';
import type { Variant } from './variant.js';

export interface PhotoListing {
  readonly id: string;
  readonly status: 'processing' | 'ready' | 'failed_upload' | 'remove_failed';
  readonly altText: string | null;
  readonly originalContentType: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly error: string | null;
  readonly createdAt: Date;
}

const LISTING_COLUMNS = {
  id: photo.id,
  status: photo.status,
  altText: photo.altText,
  originalContentType: photo.originalContentType,
  width: photo.width,
  height: photo.height,
  error: photo.error,
  createdAt: photo.createdAt,
};

export const insertProcessingPhoto = async (
  db: Db,
  input: {
    readonly id: string;
    readonly contentType: string;
    readonly sizeBytes: number;
  },
): Promise<void> => {
  await db.insert(photo).values({
    id: input.id,
    status: 'processing',
    originalContentType: input.contentType,
    originalSizeBytes: input.sizeBytes,
  });
};

export interface VersionInput {
  readonly variant: Variant;
  readonly contentType: string;
  readonly width: number;
  readonly height: number;
  readonly contentHash: string;
  readonly isPublic: boolean;
  /** Lazy, so the caller reads result files one at a time (research R8). */
  readonly bytes: () => Promise<Buffer>;
}

/**
 * `processing → ready` in one transaction with every version row and blob.
 * Conditional: zero rows updated (the sweep got there first) rolls back and
 * stores nothing — the sweep's verdict stands.
 */
export const storeReadyPhoto = async (
  db: Db,
  input: {
    readonly photoId: string;
    readonly width: number | null;
    readonly height: number | null;
    readonly versions: readonly VersionInput[];
  },
): Promise<{ readonly stored: boolean }> =>
  db.transaction(async (tx) => {
    const flipped = await tx
      .update(photo)
      .set({
        status: 'ready',
        width: input.width,
        height: input.height,
        updatedAt: new Date(),
      })
      .where(and(eq(photo.id, input.photoId), eq(photo.status, 'processing')))
      .returning({ id: photo.id });
    if (flipped.length === 0) {
      return { stored: false };
    }
    for (const version of input.versions) {
      await tx.insert(photoVersion).values({
        photoId: input.photoId,
        variant: version.variant,
        contentType: version.contentType,
        width: version.width,
        height: version.height,
        contentHash: version.contentHash,
        isPublic: version.isPublic,
      });
      // One file at a time in the main process (research R8 step 10).
      const bytes = await version.bytes();
      await tx.insert(photoBlob).values({
        photoId: input.photoId,
        variant: version.variant,
        bytes,
      });
    }
    return { stored: true };
  });

/**
 * `processing → failed_upload`, conditional like the ready flip so a late
 * failure never overwrites what the sweep or an admin did to the row.
 */
export const markPhotoFailed = async (
  db: Db,
  input: { readonly photoId: string; readonly error: string },
): Promise<void> => {
  await db
    .update(photo)
    .set({ status: 'failed_upload', error: input.error, updatedAt: new Date() })
    .where(and(eq(photo.id, input.photoId), eq(photo.status, 'processing')));
};

const liveIdsArray = (liveIds: readonly string[]) =>
  rawSql`ARRAY[${
    liveIds.length === 0
      ? rawSql``
      : rawSql.join(
          liveIds.map((id) => rawSql`${id}`),
          rawSql`, `,
        )
  }]::uuid[]`;

/**
 * The opportunistic staleness sweep (run on photo-library reads): abandoned
 * `processing` rows older than 15 minutes by the DATABASE's clock become
 * removable `failed_upload`, except the ids the pool still holds. The live
 * ids are a REQUIRED argument — an empty pool is an empty array (bound as
 * `'{}'`), never NULL, because `id <> ALL(NULL)` would sweep nothing.
 */
export const sweepStaleProcessing = async (
  db: Db,
  liveIds: readonly string[],
): Promise<number> => {
  const rows = (await db.execute(
    rawSql`
      UPDATE photo SET
        status = 'failed_upload',
        error = 'the upload was interrupted before processing finished; upload it again',
        updated_at = now()
      WHERE status = 'processing'
        AND created_at < now() - interval '15 minutes'
        AND id <> ALL(${liveIdsArray(liveIds)})
      RETURNING id
    `,
  )) as unknown as { id: string }[];
  return rows.length;
};

/**
 * Whether the library should keep polling: a `processing` row younger than
 * the sweep window by the database's clock, or one the pool still holds.
 */
export const pollWhileProcessing = async (
  db: Db,
  liveIds: readonly string[],
): Promise<boolean> => {
  const rows = (await db.execute(
    rawSql`
      SELECT 1 AS one FROM photo
      WHERE status = 'processing'
        AND (created_at >= now() - interval '15 minutes'
          OR id = ANY(${liveIdsArray(liveIds)}))
      LIMIT 1
    `,
  )) as unknown as { one: number }[];
  return rows.length > 0;
};

export const listPhotos = async (db: Db): Promise<readonly PhotoListing[]> =>
  db.select(LISTING_COLUMNS).from(photo).orderBy(asc(photo.createdAt));

export const readPhoto = async (
  db: Db,
  photoId: string,
): Promise<PhotoListing | null> => {
  const [row] = await db.select(LISTING_COLUMNS).from(photo).where(eq(photo.id, photoId));
  return row ?? null;
};

export interface PhotoUse {
  readonly use: string;
}

// The usage queries live in photo-usage.ts (re-exported here for callers
// that import them from this module).
export { photoUsage, photoUsageForPhotos } from './photo-usage.js';

export type RemoveResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'in-use'; readonly uses: readonly string[] }
  | { readonly ok: false; readonly reason: 'missing' }
  | {
      readonly ok: false;
      readonly reason: 'failed';
      readonly message: string;
      readonly marked: boolean;
    };

/**
 * Removal is ONE transaction: lock `FOR UPDATE` (waits for in-flight
 * referencing saves to commit), in-use check for EVERY status, then the
 * cascading delete. On a failure of that transaction, a SEPARATE
 * transaction locks the row, re-runs the in-use check, and marks
 * `remove_failed` conditionally on the prior status — a save that started
 * using the photo in between leaves it at its prior status with the usage
 * refusal. Retry re-runs the same removal.
 */
export const removePhoto = async (
  db: Db,
  photoId: string,
  hooks: {
    /** Test-only: runs between the failed delete and the marking transaction. */
    readonly beforeMarking?: () => Promise<void>;
  } = {},
): Promise<RemoveResult> => {
  let priorStatus: string | null = null;
  try {
    return await db.transaction(async (tx) => {
      const rows = (await tx.execute(
        rawSql`SELECT status FROM photo WHERE id = ${photoId}::uuid FOR UPDATE`,
      )) as unknown as { status: string }[];
      const row = rows[0];
      if (row === undefined) {
        return { ok: false, reason: 'missing' } as const;
      }
      priorStatus = row.status;
      const uses = await usesOf(tx, photoId);
      if (uses.length > 0) {
        return { ok: false, reason: 'in-use', uses } as const;
      }
      await tx.delete(photo).where(eq(photo.id, photoId));
      return { ok: true } as const;
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    let marked = false;
    if (priorStatus !== null) {
      await hooks.beforeMarking?.();
      try {
        marked = await db.transaction(async (tx) => {
          await tx.execute(
            rawSql`SELECT status FROM photo WHERE id = ${photoId}::uuid FOR UPDATE`,
          );
          const uses = await usesOf(tx, photoId);
          if (uses.length > 0) {
            return false; // now in use: keep the prior status, no mark
          }
          const updated = (await tx.execute(
            rawSql`UPDATE photo SET status = 'remove_failed', error = ${message},
                   updated_at = now()
                   WHERE id = ${photoId}::uuid AND status = ${priorStatus}::photo_status
                   RETURNING id`,
          )) as unknown as { id: string }[];
          return updated.length > 0;
        });
      } catch {
        marked = false; // even the marking failed: prior status, bytes intact
      }
    }
    return { ok: false, reason: 'failed', message, marked };
  }
};

export type AltTextResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

/** Alt text can't be cleared while the photo is in a page use (FR-016d). */
export const updateAltText = async (
  db: Db,
  input: { readonly photoId: string; readonly altText: string | null },
): Promise<AltTextResult> =>
  db.transaction(async (tx) => {
    const rows = (await tx.execute(
      rawSql`SELECT status FROM photo WHERE id = ${input.photoId}::uuid FOR UPDATE`,
    )) as unknown as { status: string }[];
    if (rows.length === 0) {
      return { ok: false, message: 'That photo no longer exists.' };
    }
    if (input.altText === null || input.altText.trim() === '') {
      const uses = await usesOf(tx, input.photoId);
      const pageUses = uses.filter((use) =>
        ['the book cover', 'the headshot', 'the About photos', 'the logo'].includes(use),
      );
      if (pageUses.length > 0) {
        return {
          ok: false,
          message: `Alt text can’t be cleared while the photo is used as ${pageUses.join(', ')}.`,
        };
      }
    }
    await tx
      .update(photo)
      .set({ altText: input.altText, updatedAt: new Date() })
      .where(eq(photo.id, input.photoId));
    return { ok: true };
  });

export interface VersionListing {
  readonly variant: Variant;
  readonly contentType: string;
  readonly width: number;
  readonly height: number;
  readonly contentHash: string;
  readonly isPublic: boolean;
}

/** One query for many photos' versions (the library and the pickers would
 * otherwise run listVersions per photo on every poll). */
export const listVersionsForPhotos = async (
  db: Db,
  photoIds: readonly string[],
): Promise<ReadonlyMap<string, readonly VersionListing[]>> => {
  const result = new Map<string, VersionListing[]>();
  if (photoIds.length === 0) {
    return result;
  }
  const rows = await db
    .select({
      photoId: photoVersion.photoId,
      variant: photoVersion.variant,
      contentType: photoVersion.contentType,
      width: photoVersion.width,
      height: photoVersion.height,
      contentHash: photoVersion.contentHash,
      isPublic: photoVersion.isPublic,
    })
    .from(photoVersion)
    .where(inArray(photoVersion.photoId, [...photoIds]));
  for (const { photoId, ...version } of rows) {
    const list = result.get(photoId);
    if (list === undefined) {
      result.set(photoId, [version]);
    } else {
      list.push(version);
    }
  }
  return result;
};

export const listVersions = async (
  db: Db,
  photoId: string,
): Promise<readonly VersionListing[]> =>
  db
    .select({
      variant: photoVersion.variant,
      contentType: photoVersion.contentType,
      width: photoVersion.width,
      height: photoVersion.height,
      contentHash: photoVersion.contentHash,
      isPublic: photoVersion.isPublic,
    })
    .from(photoVersion)
    .where(eq(photoVersion.photoId, photoId));
