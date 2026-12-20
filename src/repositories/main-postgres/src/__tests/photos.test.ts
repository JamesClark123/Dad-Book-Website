/**
 * Photo state transitions (T019a; data-model.md). Non-HTTP boundary: these
 * run against a real test Postgres (README's test pattern), no mocks.
 */

import { randomUUID } from 'node:crypto';
import { sql as rawSql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbClient } from '../client.js';
import {
  insertProcessingPhoto,
  listVersions,
  markPhotoFailed,
  pollWhileProcessing,
  readPhoto,
  storeReadyPhoto,
  sweepStaleProcessing,
} from '../photos.js';
import { readVariantBytes } from '../photo-reads.js';
import { backdatePhoto, testClient, truncateAll } from './support/test-db.js';

const client: DbClient = testClient();

beforeEach(async () => {
  await truncateAll(client);
});

afterAll(async () => {
  await client.sql.end();
});

const processingPhoto = async (): Promise<string> => {
  const id = randomUUID();
  await insertProcessingPhoto(client.db, {
    id,
    contentType: 'image/heic',
    sizeBytes: 999,
  });
  return id;
};

const version = (id: string, variant: 'original' | 'w320') => ({
  variant,
  contentType: 'image/jpeg',
  width: 1000,
  height: 700,
  contentHash: `${variant}-${id}`,
  isPublic: variant !== 'original',
  bytes: async () => Buffer.from(`${variant}-${id}`),
});

const blobCount = async (): Promise<number> => {
  const rows = (await client.db.execute(
    rawSql`SELECT count(*)::int AS count FROM photo_blob`,
  )) as unknown as { count: number }[];
  return rows[0]?.count ?? -1;
};

describe('processing to ready', () => {
  it('stores every version and blob with the flip, in one transaction', async () => {
    const id = await processingPhoto();
    const result = await storeReadyPhoto(client.db, {
      photoId: id,
      width: 1000,
      height: 700,
      versions: [version(id, 'original'), version(id, 'w320')],
    });
    expect(result.stored).toBe(true);
    expect(await readPhoto(client.db, id)).toMatchObject({
      status: 'ready',
      width: 1000,
    });
    expect((await listVersions(client.db, id)).map((v) => v.variant).sort()).toEqual([
      'original',
      'w320',
    ]);
    const bytes = await readVariantBytes(client.db, id, 'w320', `w320-${id}`);
    expect(bytes?.bytes.toString()).toBe(`w320-${id}`);
  });

  it('the conditional flip loses to the sweep without storing bytes', async () => {
    const id = await processingPhoto();
    await backdatePhoto(client, id, 20);
    expect(await sweepStaleProcessing(client.db, [])).toBe(1);
    const result = await storeReadyPhoto(client.db, {
      photoId: id,
      width: 1000,
      height: 700,
      versions: [version(id, 'original')],
    });
    expect(result.stored).toBe(false);
    expect(await readPhoto(client.db, id)).toMatchObject({ status: 'failed_upload' });
    expect(await listVersions(client.db, id)).toEqual([]);
    expect(await blobCount()).toBe(0);
  });

  it('a stale content hash reads nothing (content-addressed URLs)', async () => {
    const id = await processingPhoto();
    await storeReadyPhoto(client.db, {
      photoId: id,
      width: 1000,
      height: 700,
      versions: [version(id, 'w320')],
    });
    expect(await readVariantBytes(client.db, id, 'w320', 'stale-hash')).toBeNull();
  });
});

describe('the staleness sweep (live ids are a required argument)', () => {
  it('leaves a stale row alone when its id is passed as live, sweeps it when the pool is empty', async () => {
    const id = await processingPhoto();
    await backdatePhoto(client, id, 20);
    expect(await sweepStaleProcessing(client.db, [id])).toBe(0);
    expect(await readPhoto(client.db, id)).toMatchObject({ status: 'processing' });
    expect(await sweepStaleProcessing(client.db, [])).toBe(1);
    expect(await readPhoto(client.db, id)).toMatchObject({ status: 'failed_upload' });
  });

  it('never sweeps rows younger than 15 minutes', async () => {
    const id = await processingPhoto();
    expect(await sweepStaleProcessing(client.db, [])).toBe(0);
    expect(await readPhoto(client.db, id)).toMatchObject({ status: 'processing' });
  });

  it('pollWhileProcessing: young rows poll; old rows only while the pool holds them', async () => {
    const id = await processingPhoto();
    expect(await pollWhileProcessing(client.db, [])).toBe(true);
    await backdatePhoto(client, id, 20);
    expect(await pollWhileProcessing(client.db, [])).toBe(false);
    expect(await pollWhileProcessing(client.db, [id])).toBe(true);
  });
});

describe('late failure writes are conditional', () => {
  it('a late failed_upload write after the sweep changes nothing', async () => {
    const id = await processingPhoto();
    await backdatePhoto(client, id, 20);
    await sweepStaleProcessing(client.db, []);
    await markPhotoFailed(client.db, { photoId: id, error: 'late decode error' });
    const row = await readPhoto(client.db, id);
    expect(row?.status).toBe('failed_upload');
    expect(row?.error).toContain('interrupted'); // the sweep's wording, not the late one
  });

  it('a failure write lands on a processing row and records its error', async () => {
    const id = await processingPhoto();
    await markPhotoFailed(client.db, {
      photoId: id,
      error: 'processing ran out of memory',
    });
    expect(await readPhoto(client.db, id)).toMatchObject({
      status: 'failed_upload',
      error: 'processing ran out of memory',
    });
  });
});
