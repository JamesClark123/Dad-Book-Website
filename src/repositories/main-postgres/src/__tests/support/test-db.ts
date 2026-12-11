/**
 * Shared integration-test plumbing: a client against the package's test
 * Postgres (`.env`'s DATABASE_URL — see the README's non-HTTP test pattern),
 * truncation between tests, and fixture builders.
 */

import { randomUUID } from 'node:crypto';
import { sql as rawSql } from 'drizzle-orm';
import { createClient, type DbClient } from '../../client.js';
import { seedStore } from '../../seed.js';
import { insertProcessingPhoto, storeReadyPhoto } from '../../photos.js';

export const testClient = (onQuery?: (query: string) => void): DbClient => {
  const url = process.env.DATABASE_URL;
  if (url === undefined || url === '') {
    throw new Error(
      '@tms/main-postgres integration tests need DATABASE_URL (see .env.example and the README)',
    );
  }
  return createClient(url, { max: 8, onQuery });
};

const ALL_TABLES = [
  'photo_blob',
  'photo_version',
  'book',
  'author_profile',
  'site_settings',
  'session',
  'admin_account',
  'email_throttle',
  'source_throttle',
  'photo',
];

export const truncateAll = async (client: DbClient): Promise<void> => {
  await client.sql.unsafe(
    `TRUNCATE ${ALL_TABLES.map((table) => `"${table}"`).join(', ')} CASCADE`,
  );
};

export const seedContent = async (client: DbClient): Promise<void> => {
  const result = await seedStore(client.db, {
    email: 'owner@example.com',
    passwordHash: 'x'.repeat(32),
  });
  if (!result.ok) {
    throw new Error(`fixture seed failed: ${result.message}`);
  }
};

/** A `ready` photo with a minimal version/blob set. */
export const readyPhoto = async (
  client: DbClient,
  options: {
    readonly altText?: string | null;
    readonly width?: number;
    readonly contentType?: string;
  } = {},
): Promise<string> => {
  const id = randomUUID();
  await insertProcessingPhoto(client.db, {
    id,
    contentType: options.contentType ?? 'image/jpeg',
    sizeBytes: 1234,
  });
  const stored = await storeReadyPhoto(client.db, {
    photoId: id,
    width: options.width ?? 1200,
    height: 800,
    versions: [
      {
        variant: 'original',
        contentType: options.contentType ?? 'image/jpeg',
        width: options.width ?? 1200,
        height: 800,
        contentHash: `hash-original-${id}`,
        isPublic: false,
        bytes: async () => Buffer.from(`original-${id}`),
      },
      {
        variant: 'w320',
        contentType: 'image/webp',
        width: 320,
        height: 213,
        contentHash: `hash-w320-${id}`,
        isPublic: true,
        bytes: async () => Buffer.from(`w320-${id}`),
      },
    ],
  });
  if (!stored.stored) {
    throw new Error('fixture photo did not store');
  }
  if (options.altText !== null) {
    await client.db.execute(
      rawSql`UPDATE photo SET alt_text = ${options.altText ?? 'alt text'} WHERE id = ${id}::uuid`,
    );
  }
  return id;
};

export const backdatePhoto = async (
  client: DbClient,
  photoId: string,
  minutes: number,
): Promise<void> => {
  await client.db.execute(
    rawSql`UPDATE photo SET created_at = now() - make_interval(mins => ${minutes})
           WHERE id = ${photoId}::uuid`,
  );
};
