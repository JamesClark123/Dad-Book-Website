/**
 * The photo library loader (T051) and the photo pickers (FR-016d) against a
 * real database: usage comes from ONE batched query for all photos, and the
 * site-icon picker offers any ready photo, alt text or not.
 */

import { randomUUID } from 'node:crypto';
import type { ImagePool } from '@tms/images';
import type { DbClient } from '@tms/main-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  readyCoverPhoto,
  seedContent,
  testClient,
  truncateAll,
} from '../../test-support/db.js';
import { contextFor } from '../../test-support/middleware.js';
import { adminContext, serverContext } from '../../server/app-context.js';
import { eligibleForUse, photoOptions } from '../../server/photo-pickers.js';
import { loader } from '../admin.photos.js';

let client: DbClient;

beforeAll(() => {
  client = testClient();
});

afterAll(async () => {
  await client.sql.end({ timeout: 5 });
});

beforeEach(async () => {
  await truncateAll(client);
  await seedContent(client);
});

const libraryArgs = () => {
  const context = contextFor(client);
  const pool = { activeIds: () => [] } as unknown as ImagePool;
  context.set(serverContext, {
    remoteAddress: '203.0.113.9',
    nonce: 'n',
    client,
    pool,
  });
  context.set(adminContext, {
    accountId: randomUUID(),
    email: 'admin@example.com',
    mustChangePassword: false,
  });
  return {
    request: new Request('http://x/admin/photos?uploadError=type'),
    context,
    params: {},
  } as unknown as Parameters<typeof loader>[0];
};

describe('the library loader', () => {
  it('lists every photo with its uses (batched; see main-postgres photo-usage)', async () => {
    const cover = await readyCoverPhoto(client, 'Cover');
    const unused = await readyCoverPhoto(client, 'Unused');
    await client.sql`UPDATE book SET cover_photo_id = ${cover}`;
    await client.sql`UPDATE site_settings SET site_icon_photo_id = ${cover}`;
    const data = await loader(libraryArgs());
    const byId = new Map(data.photos.map((photo) => [photo.id, photo]));
    expect(byId.get(cover)?.uses).toEqual(['the book cover', 'the site icon']);
    expect(byId.get(unused)?.uses).toEqual([]);
    expect(byId.get(cover)?.thumbnail).toContain(`/admin/photos/${cover}/`);
    expect(data.uploadError).toBe('type');
    expect(data.uploaded).toBe(false);
  });
});

describe('the photo pickers (FR-016d)', () => {
  it('the site icon takes any ready photo, with or without alt text', async () => {
    const noAlt = await readyCoverPhoto(client, 'x');
    await client.sql`UPDATE photo SET alt_text = NULL WHERE id = ${noAlt}`;
    const iconIds = (await photoOptions(client.db, 'site-icon')).map(
      (option) => option.id,
    );
    expect(iconIds).toContain(noAlt);
    // Page uses still need alt text.
    const coverIds = (await photoOptions(client.db, 'cover')).map((option) => option.id);
    expect(coverIds).not.toContain(noAlt);
  });

  it('eligibility by use', () => {
    const base = {
      id: randomUUID(),
      status: 'ready' as const,
      altText: 'Alt',
      originalContentType: 'image/jpeg',
      width: 1200,
      height: 800,
      error: null,
      createdAt: new Date(),
    };
    const ico = { ...base, originalContentType: 'image/x-icon', altText: null };
    const narrow = { ...base, width: 100 };
    expect(eligibleForUse({ ...base, status: 'processing' }, 'site-icon')).toBe(false);
    expect(eligibleForUse(ico, 'site-icon')).toBe(true);
    expect(eligibleForUse(ico, 'logo')).toBe(false);
    expect(eligibleForUse(narrow, 'logo')).toBe(true);
    expect(eligibleForUse({ ...base, altText: ' ' }, 'logo')).toBe(false);
    expect(eligibleForUse(narrow, 'share')).toBe(false);
    expect(eligibleForUse({ ...base, altText: null }, 'share')).toBe(true);
    expect(eligibleForUse(narrow, 'cover')).toBe(false);
    expect(eligibleForUse(base, 'headshot')).toBe(true);
  });
});
