/**
 * Integration-test plumbing (the `@tms/main-postgres` non-HTTP pattern): a
 * client against the test Postgres from `.env`'s DATABASE_URL, truncation
 * between tests, and session fixtures for the guard tests.
 */

import { randomUUID } from 'node:crypto';
import {
  createAdmin,
  createClient,
  createSession,
  type DbClient,
  insertProcessingPhoto,
  seedStore,
  storeReadyPhoto,
  type VersionInput,
} from '@tms/main-postgres';
import {
  generateSessionToken,
  hashSessionToken,
  SESSION_COOKIE_NAME,
} from '../server/session.js';

export const testClient = (): DbClient => {
  const url = process.env.DATABASE_URL;
  if (url === undefined || url === '') {
    throw new Error('@tms/web integration tests need DATABASE_URL (see .env.example)');
  }
  return createClient(url, { max: 4 });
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

/** Seeds the singletons + first admin (hash is inert; sign-in not tested here). */
export const seedContent = async (client: DbClient): Promise<void> => {
  const result = await seedStore(client.db, {
    email: 'owner@example.com',
    passwordHash: 'x'.repeat(32),
  });
  if (!result.ok) {
    throw new Error(`fixture seed failed: ${result.message}`);
  }
};

export interface SessionFixture {
  readonly accountId: string;
  readonly token: string;
  readonly cookie: string;
}

/** A second admin account with a live session cookie. */
export const adminSession = async (
  client: DbClient,
  options: { readonly mustChangePassword?: boolean } = {},
): Promise<SessionFixture> => {
  const email = `admin-${randomUUID()}@example.com`;
  const created = await createAdmin(client.db, {
    email,
    passwordHash: 'y'.repeat(32),
  });
  if (!created.ok) {
    throw new Error(created.message);
  }
  if (options.mustChangePassword !== true) {
    await client.sql`UPDATE admin_account
      SET must_change_password = false, password_self_set = true
      WHERE email = ${email}`;
  }
  const [row] = await client.sql`SELECT id FROM admin_account WHERE email = ${email}`;
  const accountId = (row as { id: string }).id;
  const token = generateSessionToken();
  await createSession(client.db, { accountId, tokenHash: hashSessionToken(token) });
  return { accountId, token, cookie: `${SESSION_COOKIE_NAME}=${token}` };
};

export const launchState = async (
  client: DbClient,
  launched: boolean,
  launchedOnce: boolean,
): Promise<void> => {
  await client.sql`UPDATE site_settings
    SET launched = ${launched}, launched_once = ${launchedOnce} WHERE id = 1`;
};

const coverVersion = (
  variant: VersionInput['variant'],
  contentType: string,
  width: number,
  height: number,
  contentHash: string,
  isPublic: boolean,
): VersionInput => ({
  variant,
  contentType,
  width,
  height,
  contentHash,
  isPublic,
  bytes: () => Promise.resolve(Buffer.from(`bytes-${variant}`)),
});

/** A `ready` raster photo with the hero's variant set and fixed hashes. */
export const readyCoverPhoto = async (
  client: DbClient,
  altText: string,
): Promise<string> => {
  const photoId = randomUUID();
  await insertProcessingPhoto(client.db, {
    id: photoId,
    contentType: 'image/jpeg',
    sizeBytes: 1_000,
  });
  await storeReadyPhoto(client.db, {
    photoId,
    width: 1600,
    height: 2400,
    versions: [
      coverVersion('original', 'image/jpeg', 1600, 2400, 'abcd0000', false),
      coverVersion('w320', 'image/webp', 320, 480, 'abcd0320', true),
      coverVersion('w640', 'image/webp', 640, 960, 'abcd0640', true),
      coverVersion('jpeg1440', 'image/jpeg', 1440, 2160, 'abcd1440', true),
      coverVersion('share', 'image/jpeg', 1200, 630, 'abcd5a4e', true),
    ],
  });
  await client.sql`UPDATE photo SET alt_text = ${altText} WHERE id = ${photoId}`;
  return photoId;
};
