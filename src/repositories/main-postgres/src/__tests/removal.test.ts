/**
 * Photo removal and the FR-019a save-vs-removal races (T019a): removal is
 * one transaction with the in-use check for every status; a failed delete
 * is marked `remove_failed` by a separate re-checking transaction; retry
 * re-runs the same removal.
 */

import { sql as rawSql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbClient } from '../client.js';
import { saveContentFields } from '../content.js';
import {
  listVersions,
  photoUsage,
  readPhoto,
  removePhoto,
  updateAltText,
} from '../photos.js';
import { readyPhoto, seedContent, testClient, truncateAll } from './support/test-db.js';

const client: DbClient = testClient();

beforeEach(async () => {
  await truncateAll(client);
  await seedContent(client);
});

afterAll(async () => {
  await client.sql.end();
});

describe('single-transaction removal', () => {
  it('removes an unused photo with every version and blob (all-or-nothing)', async () => {
    const id = await readyPhoto(client);
    expect(await removePhoto(client.db, id)).toEqual({ ok: true });
    expect(await readPhoto(client.db, id)).toBeNull();
    expect(await listVersions(client.db, id)).toEqual([]);
  });

  it('refuses with the usage list when the photo is in use, whatever its status', async () => {
    const id = await readyPhoto(client);
    const saved = await saveContentFields(client.db, {
      target: 'book',
      fields: { coverPhotoId: id },
    });
    expect(saved.ok).toBe(true);
    const result = await removePhoto(client.db, id);
    expect(result).toMatchObject({ ok: false, reason: 'in-use' });
    if (!result.ok && result.reason === 'in-use') {
      expect(result.uses).toContain('the book cover');
    }
  });

  it('names an about-photos use through the jsonb list', async () => {
    const id = await readyPhoto(client);
    const saved = await saveContentFields(client.db, {
      target: 'author',
      fields: { aboutPhotos: [{ photoId: id, caption: 'camping' }] },
    });
    expect(saved.ok).toBe(true);
    expect(await photoUsage(client.db, id)).toContain('the About photos');
    const result = await removePhoto(client.db, id);
    expect(result).toMatchObject({ ok: false, reason: 'in-use' });
  });

  it('reports a missing photo', async () => {
    expect(await removePhoto(client.db, '00000000-0000-4000-8000-000000000000')).toEqual({
      ok: false,
      reason: 'missing',
    });
  });
});

describe('removal failure and the marking transaction', () => {
  const addRestrictingTable = async (photoId: string): Promise<void> => {
    await client.sql.unsafe(
      `CREATE TABLE IF NOT EXISTS test_photo_pin (
         photo_id uuid REFERENCES photo(id) ON DELETE RESTRICT
       )`,
    );
    await client.db.execute(
      rawSql`INSERT INTO test_photo_pin (photo_id) VALUES (${photoId}::uuid)`,
    );
  };

  const dropRestrictingTable = async (): Promise<void> => {
    await client.sql.unsafe('DROP TABLE IF EXISTS test_photo_pin');
  };

  it('a forced delete failure records remove_failed, and retry succeeds', async () => {
    const id = await readyPhoto(client);
    await addRestrictingTable(id);
    const failed = await removePhoto(client.db, id);
    expect(failed).toMatchObject({ ok: false, reason: 'failed', marked: true });
    expect(await readPhoto(client.db, id)).toMatchObject({ status: 'remove_failed' });
    // All bytes are intact: nothing was half-removed.
    expect((await listVersions(client.db, id)).length).toBeGreaterThan(0);

    await dropRestrictingTable();
    expect(await removePhoto(client.db, id)).toEqual({ ok: true });
    expect(await readPhoto(client.db, id)).toBeNull();
  });

  it('the interleaving: delete fails, another save references the photo, the marking re-check leaves it ready and in use', async () => {
    const id = await readyPhoto(client);
    await addRestrictingTable(id);
    const failed = await removePhoto(client.db, id, {
      beforeMarking: async () => {
        // Another admin's save lands between the failed delete and the
        // marking transaction; the photo is still ready, so it passes.
        const saved = await saveContentFields(client.db, {
          target: 'author',
          fields: { aboutPhotos: [{ photoId: id, caption: null }] },
        });
        expect(saved.ok).toBe(true);
      },
    });
    // The marking re-check found the photo in use: no remove_failed mark.
    expect(failed).toMatchObject({ ok: false, reason: 'failed', marked: false });
    expect(await readPhoto(client.db, id)).toMatchObject({ status: 'ready' });
    expect(await photoUsage(client.db, id)).toContain('the About photos');
    await dropRestrictingTable();

    // A later removal is refused with the usage list (never deleted from
    // under the about-photos list, which has no FK).
    const again = await removePhoto(client.db, id);
    expect(again).toMatchObject({ ok: false, reason: 'in-use' });
  });

  it('a late failure write after remove_failed changes nothing', async () => {
    const id = await readyPhoto(client);
    await addRestrictingTable(id);
    await removePhoto(client.db, id);
    expect(await readPhoto(client.db, id)).toMatchObject({ status: 'remove_failed' });
    const { markPhotoFailed } = await import('../photos.js');
    await markPhotoFailed(client.db, { photoId: id, error: 'late worker failure' });
    const row = await readPhoto(client.db, id);
    expect(row?.status).toBe('remove_failed');
    expect(row?.error).not.toBe('late worker failure');
    await dropRestrictingTable();
  });
});

describe('the save-vs-removal race (FR-019a), both orders', () => {
  it('removal first: the overlapped save is refused naming the photo', async () => {
    const id = await readyPhoto(client);
    // Open the removal transaction and hold its FOR UPDATE lock.
    let releaseLock: () => void = () => undefined;
    const lockHeld = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    let lockAcquired: () => void = () => undefined;
    const acquired = new Promise<void>((resolve) => {
      lockAcquired = resolve;
    });
    const removal = client.sql.begin(async (sql) => {
      await sql`SELECT status FROM photo WHERE id = ${id}::uuid FOR UPDATE`;
      lockAcquired();
      await lockHeld;
      await sql`DELETE FROM photo WHERE id = ${id}::uuid`;
    });
    await acquired;
    // The save's FOR SHARE blocks until the removal commits, then sees no row.
    const save = saveContentFields(client.db, {
      target: 'author',
      fields: { aboutPhotos: [{ photoId: id, caption: null }] },
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    releaseLock();
    await removal;
    const result = await save;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('removed by another admin');
    }
    // The page never points at a missing photo.
    const [row] = (await client.db.execute(
      rawSql`SELECT about_photos FROM author_profile WHERE id = 1`,
    )) as unknown as { about_photos: unknown[] }[];
    expect(row?.about_photos).toEqual([]);
  });

  it('save first: the removal that waited sees the committed reference and refuses', async () => {
    const id = await readyPhoto(client);
    // Open the save transaction and hold its FOR SHARE lock.
    let releaseLock: () => void = () => undefined;
    const lockHeld = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    let lockAcquired: () => void = () => undefined;
    const acquired = new Promise<void>((resolve) => {
      lockAcquired = resolve;
    });
    const save = client.sql.begin(async (sql) => {
      await sql`SELECT id FROM photo WHERE id = ${id}::uuid FOR SHARE`;
      lockAcquired();
      await lockHeld;
      await sql`UPDATE author_profile
                SET about_photos = ${JSON.stringify([{ photoId: id, caption: null }])}::jsonb
                WHERE id = 1`;
    });
    await acquired;
    const removal = removePhoto(client.db, id); // FOR UPDATE waits on the save
    await new Promise((resolve) => setTimeout(resolve, 100));
    releaseLock();
    await save;
    const result = await removal;
    expect(result).toMatchObject({ ok: false, reason: 'in-use' });
    expect(await readPhoto(client.db, id)).toMatchObject({ status: 'ready' });
  });
});

describe('alt-text clear-protection (FR-016d)', () => {
  it('refuses clearing alt text while the photo fills a page use', async () => {
    const id = await readyPhoto(client);
    await saveContentFields(client.db, { target: 'book', fields: { coverPhotoId: id } });
    const cleared = await updateAltText(client.db, { photoId: id, altText: '   ' });
    expect(cleared.ok).toBe(false);
    if (!cleared.ok) {
      expect(cleared.message).toContain('the book cover');
    }
    const updated = await updateAltText(client.db, { photoId: id, altText: 'New alt' });
    expect(updated.ok).toBe(true);
  });

  it('refuses alt-text updates on a missing photo', async () => {
    const result = await updateAltText(client.db, {
      photoId: '00000000-0000-4000-8000-000000000000',
      altText: 'x',
    });
    expect(result.ok).toBe(false);
  });

  it('allows clearing alt text on an unused photo', async () => {
    const id = await readyPhoto(client);
    expect(await updateAltText(client.db, { photoId: id, altText: null })).toEqual({
      ok: true,
    });
  });
});
