/**
 * The photo read paths (photo-reads.ts) against a real test Postgres
 * (README's non-HTTP test pattern): the public byte reader refuses
 * non-public rows even with the right hash, and the batched summary read.
 */

import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbClient } from '../client.js';
import {
  readPhotoSummaries,
  readPublicVariantBytes,
  readVariantBytes,
} from '../photo-reads.js';
import { readyPhoto, testClient, truncateAll } from './support/test-db.js';

const client: DbClient = testClient();

beforeEach(async () => {
  await truncateAll(client);
});

afterAll(async () => {
  await client.sql.end({ timeout: 5 });
});

describe('readPublicVariantBytes (FR-011a, FR-014a)', () => {
  it('reads a public variant by content hash', async () => {
    const id = await readyPhoto(client);
    const bytes = await readPublicVariantBytes(client.db, id, 'w320', `hash-w320-${id}`);
    expect(bytes?.bytes.toString()).toBe(`w320-${id}`);
    expect(bytes?.contentType).toBe('image/webp');
  });

  it('refuses a non-public row even with the matching hash', async () => {
    const id = await readyPhoto(client);
    const hash = `hash-original-${id}`;
    expect(await readPublicVariantBytes(client.db, id, 'original', hash)).toBeNull();
    // The admin reader is not restricted by is_public.
    expect(await readVariantBytes(client.db, id, 'original', hash)).not.toBeNull();
  });

  it('a stale hash reads nothing', async () => {
    const id = await readyPhoto(client);
    expect(await readPublicVariantBytes(client.db, id, 'w320', 'stale')).toBeNull();
  });
});

describe('readPhotoSummaries', () => {
  it('returns status and alt text for every found id in one map', async () => {
    const first = await readyPhoto(client, { altText: 'First' });
    const second = await readyPhoto(client, { altText: null });
    const summaries = await readPhotoSummaries(client.db, [first, second, randomUUID()]);
    expect(summaries.size).toBe(2);
    expect(summaries.get(first)).toEqual({
      id: first,
      status: 'ready',
      altText: 'First',
    });
    expect(summaries.get(second)?.altText).toBeNull();
  });

  it('an empty id list runs no query', async () => {
    expect((await readPhotoSummaries(client.db, [])).size).toBe(0);
  });
});
