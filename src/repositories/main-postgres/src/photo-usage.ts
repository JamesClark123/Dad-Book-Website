/**
 * Photo usage (FR-016a): which content uses reference a photo, by name.
 * `usesOf` is the one-photo check removal and alt-text editing run inside
 * their transactions; `photoUsageForPhotos` answers the same question for
 * a whole library page in ONE query (the library loader re-runs every 2 s
 * while photos process, so a query per photo would multiply).
 */

import { sql as rawSql } from 'drizzle-orm';
import type { Db } from './client.js';

/** In-use check (FR-016a): every referencing use, by name. Run inside a tx. */
export const usesOf = async (db: Db, photoId: string): Promise<readonly string[]> => {
  const rows = (await db.execute(
    rawSql`
      SELECT 'the book cover' AS use FROM book WHERE cover_photo_id = ${photoId}::uuid
      UNION ALL
      SELECT 'the headshot' FROM author_profile WHERE headshot_photo_id = ${photoId}::uuid
      UNION ALL
      SELECT 'the About photos' FROM author_profile
        WHERE about_photos @> ${JSON.stringify([{ photoId }])}::jsonb
      UNION ALL
      SELECT 'the logo' FROM site_settings WHERE logo_photo_id = ${photoId}::uuid
      UNION ALL
      SELECT 'the Home share image' FROM site_settings
        WHERE home_share_photo_id = ${photoId}::uuid
      UNION ALL
      SELECT 'the About share image' FROM site_settings
        WHERE about_share_photo_id = ${photoId}::uuid
      UNION ALL
      SELECT 'the site icon' FROM site_settings WHERE site_icon_photo_id = ${photoId}::uuid
    `,
  )) as unknown as { use: string }[];
  return rows.map((row) => row.use);
};

export const photoUsage = async (db: Db, photoId: string): Promise<readonly string[]> =>
  usesOf(db, photoId);

const wantedIds = (photoIds: readonly string[]) =>
  rawSql.join(
    photoIds.map((id) => rawSql`(${id}::uuid)`),
    rawSql`, `,
  );

const groupUses = (
  rows: readonly { photo_id: string; use: string }[],
): ReadonlyMap<string, readonly string[]> => {
  const result = new Map<string, string[]>();
  for (const row of rows) {
    const list = result.get(row.photo_id);
    if (list === undefined) {
      result.set(row.photo_id, [row.use]);
    } else {
      list.push(row.use);
    }
  }
  return result;
};

/**
 * Every use of every listed photo in one query, keyed by photo id, each
 * list in the same order `usesOf` returns. Photos with no use are absent.
 */
export const photoUsageForPhotos = async (
  db: Db,
  photoIds: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> => {
  if (photoIds.length === 0) {
    return new Map();
  }
  const rows = (await db.execute(
    rawSql`
      WITH wanted(id) AS (VALUES ${wantedIds(photoIds)})
      SELECT photo_id::text AS photo_id, use FROM (
        SELECT 1 AS ord, cover_photo_id AS photo_id, 'the book cover' AS use
          FROM book WHERE cover_photo_id IN (SELECT id FROM wanted)
        UNION ALL
        SELECT 2, headshot_photo_id, 'the headshot'
          FROM author_profile WHERE headshot_photo_id IN (SELECT id FROM wanted)
        UNION ALL
        SELECT DISTINCT 3, (elem->>'photoId')::uuid, 'the About photos'
          FROM author_profile,
            jsonb_array_elements(CASE WHEN jsonb_typeof(about_photos) = 'array'
              THEN about_photos ELSE '[]'::jsonb END) AS elem
          WHERE elem->>'photoId' IN (SELECT id::text FROM wanted)
        UNION ALL
        SELECT 4, logo_photo_id, 'the logo'
          FROM site_settings WHERE logo_photo_id IN (SELECT id FROM wanted)
        UNION ALL
        SELECT 5, home_share_photo_id, 'the Home share image'
          FROM site_settings WHERE home_share_photo_id IN (SELECT id FROM wanted)
        UNION ALL
        SELECT 6, about_share_photo_id, 'the About share image'
          FROM site_settings WHERE about_share_photo_id IN (SELECT id FROM wanted)
        UNION ALL
        SELECT 7, site_icon_photo_id, 'the site icon'
          FROM site_settings WHERE site_icon_photo_id IN (SELECT id FROM wanted)
      ) AS uses
      ORDER BY ord
    `,
  )) as unknown as { photo_id: string; use: string }[];
  return groupUses(rows);
};
