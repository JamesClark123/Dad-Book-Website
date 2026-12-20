/**
 * Schema-level constraints (T015) exercised against the real database, plus
 * the package surface (the barrel is what consumers import).
 */

import { getTableConfig } from 'drizzle-orm/pg-core';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
// Through the barrel deliberately: it is the package's public surface.
import {
  countAdmins,
  createClient,
  insertProcessingPhoto,
  schema,
  VARIANTS,
} from '../index.js';
import { testClient, truncateAll } from './support/test-db.js';

const client = testClient();

beforeEach(async () => {
  await truncateAll(client);
});

afterAll(async () => {
  await client.sql.end();
});

describe('schema constraints', () => {
  it('declares the nine variant slots', () => {
    expect(VARIANTS).toHaveLength(9);
    expect(VARIANTS).toContain('jpeg1440');
  });

  it('every table carries its declared checks and keys', () => {
    const tables = [
      schema.book,
      schema.authorProfile,
      schema.siteSettings,
      schema.photo,
      schema.photoVersion,
      schema.photoBlob,
      schema.adminAccount,
      schema.session,
      schema.emailThrottle,
      schema.sourceThrottle,
    ];
    const names = tables.map((table) => getTableConfig(table).name);
    expect(names).toEqual([
      'book',
      'author_profile',
      'site_settings',
      'photo',
      'photo_version',
      'photo_blob',
      'admin_account',
      'session',
      'email_throttle',
      'source_throttle',
    ]);
    expect(getTableConfig(schema.book).checks.map((check) => check.name)).toContain(
      'book_singleton',
    );
    expect(getTableConfig(schema.photoBlob).foreignKeys).toHaveLength(1);
  });

  it('the singleton check refuses a second row', async () => {
    await client.sql.unsafe(`INSERT INTO book (id) VALUES (1)`);
    await expect(client.sql.unsafe(`INSERT INTO book (id) VALUES (2)`)).rejects.toThrow();
  });

  it('a photo over 20 MB is refused by the size check', async () => {
    await expect(
      insertProcessingPhoto(client.db, {
        id: crypto.randomUUID(),
        contentType: 'image/jpeg',
        sizeBytes: 21 * 1024 * 1024,
      }),
    ).rejects.toThrow();
  });

  it('an original version can never be public', async () => {
    const id = crypto.randomUUID();
    await insertProcessingPhoto(client.db, {
      id,
      contentType: 'image/jpeg',
      sizeBytes: 10,
    });
    await expect(
      client.sql.unsafe(
        `INSERT INTO photo_version (photo_id, variant, content_type, width, height, content_hash, is_public)
         VALUES ('${id}', 'original', 'image/jpeg', 1, 1, 'h', true)`,
      ),
    ).rejects.toThrow();
  });

  it('createClient works without the debug hook', async () => {
    const url = process.env.DATABASE_URL ?? '';
    const plain = createClient(url, { max: 1 });
    try {
      expect(await countAdmins(plain.db)).toBe(0);
    } finally {
      await plain.sql.end();
    }
  });
});
