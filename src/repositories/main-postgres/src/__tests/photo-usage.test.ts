/**
 * The batched usage query (FR-016a): one query for a whole library page,
 * agreeing with the one-photo `usesOf` check for every photo.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbClient } from '../client.js';
import { photoUsage, photoUsageForPhotos } from '../photo-usage.js';
import { readyPhoto, seedContent, testClient, truncateAll } from './support/test-db.js';

const queries: string[] = [];
const client: DbClient = testClient((query) => queries.push(query));

beforeEach(async () => {
  await truncateAll(client);
  await seedContent(client);
});

afterAll(async () => {
  await client.sql.end();
});

describe('photoUsageForPhotos', () => {
  it('returns an empty map for no ids without querying', async () => {
    queries.length = 0;
    expect((await photoUsageForPhotos(client.db, [])).size).toBe(0);
    expect(queries).toEqual([]);
  });

  it('matches photoUsage for every photo, in one query', async () => {
    const a = await readyPhoto(client);
    const b = await readyPhoto(client);
    const unused = await readyPhoto(client);
    await client.sql`UPDATE book SET cover_photo_id = ${a}`;
    await client.sql`UPDATE author_profile SET headshot_photo_id = ${b},
      about_photos = ${JSON.stringify([
        { photoId: a, caption: 'one' },
        { photoId: a, caption: 'the same photo twice' },
        { photoId: b, caption: 'two' },
      ])}::jsonb`;
    await client.sql`UPDATE site_settings SET logo_photo_id = ${b},
      home_share_photo_id = ${a}, about_share_photo_id = ${b},
      site_icon_photo_id = ${a}`;

    queries.length = 0;
    const usage = await photoUsageForPhotos(client.db, [a, b, unused]);
    expect(queries.length).toBe(1);

    expect(usage.get(a)).toEqual([
      'the book cover',
      'the About photos',
      'the Home share image',
      'the site icon',
    ]);
    expect(usage.get(b)).toEqual([
      'the headshot',
      'the About photos',
      'the logo',
      'the About share image',
    ]);
    expect(usage.has(unused)).toBe(false);
    for (const id of [a, b]) {
      expect(usage.get(id)).toEqual(await photoUsage(client.db, id));
    }
  });
});
