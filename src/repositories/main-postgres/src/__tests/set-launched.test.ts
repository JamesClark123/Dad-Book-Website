/**
 * `setLaunched`'s take-offline phrase (FR-011c/d; research R14) is decided
 * on the LOCKED singleton rows, so a first launch committed while an "off"
 * request waits for the lock still demands the phrase.
 */

import { TAKE_OFFLINE_PHRASE } from '@tms/domain';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbClient } from '../client.js';
import { readSiteSettings, setLaunched } from '../content.js';
import { seedContent, testClient, truncateAll } from './support/test-db.js';

const client: DbClient = testClient();

beforeEach(async () => {
  await truncateAll(client);
  await seedContent(client);
});

afterAll(async () => {
  await client.sql.end({ timeout: 5 });
});

const markLaunched = async (): Promise<void> => {
  await client.sql`UPDATE site_settings SET launched = true, launched_once = true WHERE id = 1`;
};

describe('setLaunched(false) after the first launch', () => {
  it('refuses a missing or wrong phrase with nothing changed', async () => {
    await markLaunched();
    for (const phrase of [undefined, null, '', 'take it offline']) {
      const result = await setLaunched(client.db, false, phrase);
      expect(result).toMatchObject({ ok: false, reason: 'phrase' });
    }
    expect((await readSiteSettings(client.db)).launched).toBe(true);
  });

  it('accepts the phrase (trimmed, any case) and switches off', async () => {
    await markLaunched();
    const result = await setLaunched(
      client.db,
      false,
      `  ${TAKE_OFFLINE_PHRASE.toUpperCase()} `,
    );
    expect(result).toEqual({ ok: true, launched: false });
    expect((await readSiteSettings(client.db)).launched).toBe(false);
  });

  it('needs no phrase before the first launch', async () => {
    expect(await setLaunched(client.db, false)).toEqual({ ok: true, launched: false });
  });

  it('a first launch committed while the request waits for the lock still demands the phrase', async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let signalLocked = (): void => undefined;
    const locked = new Promise<void>((resolve) => {
      signalLocked = resolve;
    });
    const launching = client.sql.begin(async (tx) => {
      await tx`SELECT id FROM site_settings WHERE id = 1 FOR UPDATE`;
      await tx`UPDATE site_settings SET launched = true, launched_once = true WHERE id = 1`;
      signalLocked();
      await held;
    });
    await locked;
    // Before the fix this request read launched_once = false outside the
    // transaction and skipped the phrase.
    const offline = setLaunched(client.db, false);
    await new Promise((resolve) => setTimeout(resolve, 100));
    release();
    await launching;
    expect(await offline).toMatchObject({ ok: false, reason: 'phrase' });
    expect((await readSiteSettings(client.db)).launched).toBe(true);
  });

  it('a refused launch reports the gate reason', async () => {
    expect(await setLaunched(client.db, true)).toMatchObject({
      ok: false,
      reason: 'gate',
    });
  });
});
