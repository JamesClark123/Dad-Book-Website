/**
 * Client plumbing (T019a): the migration journal stays in sync with
 * `MIGRATIONS`, `migrationsApplied` reflects the tracking table, seeding is
 * idempotent, recovery never creates, and — asserted via query logging —
 * no metadata query ever selects from `photo_blob` (data-model.md).
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql as rawSql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createSession, validateSession } from '../accounts.js';
import { MIGRATIONS, migrationsApplied } from '../client.js';
import {
  listPhotos,
  listVersions,
  photoUsage,
  pollWhileProcessing,
  readPhoto,
  sweepStaleProcessing,
} from '../photos.js';
import { readVariantBytes } from '../photo-reads.js';
import { recoverAccount, seedStore } from '../seed.js';
import { readyPhoto, seedContent, testClient, truncateAll } from './support/test-db.js';

const queries: string[] = [];
const client = testClient((query) => queries.push(query));

beforeEach(async () => {
  await truncateAll(client);
  queries.length = 0;
});

afterAll(async () => {
  await client.sql.end();
});

describe('migrations', () => {
  it('MIGRATIONS matches the drizzle journal', () => {
    const journal = JSON.parse(
      readFileSync(
        join(import.meta.dirname, '..', '..', 'migrations', 'meta', '_journal.json'),
        'utf8',
      ),
    ) as { entries: { tag: string }[] };
    expect(journal.entries.map((entry) => entry.tag)).toEqual([...MIGRATIONS]);
  });

  it('migrationsApplied is true on the migrated test database', async () => {
    expect(await migrationsApplied(client)).toBe(true);
  });

  it('migrationsApplied is false when a migration is missing', async () => {
    await client.sql.unsafe(`DELETE FROM _migrations WHERE name = '0000_initial'`);
    try {
      expect(await migrationsApplied(client)).toBe(false);
    } finally {
      await client.sql.unsafe(`INSERT INTO _migrations(name) VALUES ('0000_initial')`);
    }
  });

  it('migrationsApplied is false when the tracking table is unreadable', async () => {
    await client.sql.unsafe(`ALTER TABLE _migrations RENAME TO _migrations_hidden`);
    try {
      expect(await migrationsApplied(client)).toBe(false);
    } finally {
      await client.sql.unsafe(`ALTER TABLE _migrations_hidden RENAME TO _migrations`);
    }
  });
});

describe('seeding and recovery preconditions', () => {
  it('seeding refuses a non-empty store (idempotence, FR-018a)', async () => {
    await seedContent(client);
    const again = await seedStore(client.db, {
      email: 'other@example.com',
      passwordHash: 'h',
    });
    expect(again.ok).toBe(false);
    if (!again.ok) {
      expect(again.reason).toBe('not-empty');
    }
  });

  it('recovery resets an existing account and ends its sessions; it never creates', async () => {
    await seedContent(client);
    const missing = await recoverAccount(client.db, {
      email: 'nobody@example.com',
      passwordHash: 'h',
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.reason).toBe('missing-account');
    }

    const rows = (await client.db.execute(
      rawSql`SELECT id FROM admin_account WHERE email = 'owner@example.com'`,
    )) as unknown as { id: string }[];
    const accountId = rows[0]?.id ?? '';
    await createSession(client.db, { accountId, tokenHash: 'live' });
    const recovered = await recoverAccount(client.db, {
      email: 'owner@example.com',
      passwordHash: 'new-temp-hash',
    });
    expect(recovered.ok).toBe(true);
    expect(await validateSession(client.db, 'live')).toBeNull();
    const [account] = (await client.db.execute(
      rawSql`SELECT must_change_password, password_self_set, temp_password_set_at
             FROM admin_account WHERE id = ${accountId}::uuid`,
    )) as unknown as {
      must_change_password: boolean;
      password_self_set: boolean;
      temp_password_set_at: Date | null;
    }[];
    expect(account?.must_change_password).toBe(true);
    expect(account?.password_self_set).toBe(false);
    expect(account?.temp_password_set_at).not.toBeNull();
  });
});

describe('metadata queries never touch photo_blob (data-model.md)', () => {
  it('library, usage, sweep, polling, and version listings read no blob bytes', async () => {
    await seedContent(client);
    const id = await readyPhoto(client);
    queries.length = 0;

    await listPhotos(client.db);
    await readPhoto(client.db, id);
    await listVersions(client.db, id);
    await photoUsage(client.db, id);
    await sweepStaleProcessing(client.db, [id]);
    await pollWhileProcessing(client.db, [id]);

    const blobQueries = queries.filter((query) => query.includes('photo_blob'));
    expect(blobQueries).toEqual([]);

    // The one sanctioned reader does touch it, hash-addressed.
    queries.length = 0;
    await readVariantBytes(client.db, id, 'w320', `hash-w320-${id}`);
    expect(queries.some((query) => query.includes('photo_blob'))).toBe(true);
  });
});
