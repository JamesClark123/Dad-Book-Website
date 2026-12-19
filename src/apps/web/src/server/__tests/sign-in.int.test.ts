/**
 * Sign-in under load (FR-021): the per-source cap holds for a concurrent
 * burst, the in-process verify cap refuses rather than queues, successes
 * give their source attempt back, and the dummy hash shares the real
 * hashes' Argon2 parameters (FR-020 timing).
 */

import type { DbClient } from '@tms/main-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedContent, testClient, truncateAll } from '../../test-support/db.js';
import { hashPassword } from '../password-hashing.js';
import {
  DUMMY_HASH,
  SIGN_IN_REFUSED_MESSAGE,
  SOURCE_BLOCKED_MESSAGE,
  signIn,
} from '../sign-in.js';
import {
  MAX_CONCURRENT_VERIFIES,
  releaseVerifySlot,
  tryAcquireVerifySlot,
} from '../verify-slots.js';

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

const PASSWORD = 'a-long-enough-password-42';
const SOURCE = '198.51.100.23';

const contextFor = () => ({
  db: client.db,
  remoteAddress: SOURCE,
  forwardedFor: [],
  trustProxy: 0,
});

const sourceCount = async (): Promise<number> => {
  const [row] = await client.sql`SELECT count FROM source_throttle
    WHERE bucket = ${`ip4:${SOURCE}`}`;
  return (row as { count: number } | undefined)?.count ?? 0;
};

const realAdmin = async (email: string): Promise<void> => {
  await client.sql`INSERT INTO admin_account
    (email, password_hash, password_self_set, must_change_password)
    VALUES (${email}, ${await hashPassword(PASSWORD)}, true, false)`;
};

/** Parameters segment of an encoded hash: `$argon2id$v=19$m=…,t=…,p=…`. */
const parameters = (encoded: string): string => encoded.split('$').slice(0, 4).join('$');

describe('a concurrent burst from one source (FR-021)', () => {
  it('is capped as it arrives: at most 100 attempts get past the source step', async () => {
    const outcomes = await Promise.all(
      Array.from({ length: 130 }, (_, i) =>
        signIn(contextFor(), { email: `made-up-${i}@example.com`, password: PASSWORD }),
      ),
    );
    const blocked = outcomes.filter(
      (outcome) =>
        outcome.kind === 'refused' && outcome.message === SOURCE_BLOCKED_MESSAGE,
    );
    expect(blocked).toHaveLength(30);
    expect(await sourceCount()).toBe(130);
    // The verify cap kept most of the admitted ones from reaching Argon2 or
    // the email table at all; none of the blocked ones did.
    const [emails] = await client.sql`SELECT count(*)::int AS n FROM email_throttle`;
    expect((emails as { n: number }).n).toBeLessThanOrEqual(100);
  });
});

describe('the verify cap (refuse, never queue)', () => {
  it('refuses with the generic message while every slot is busy, touching no email row', async () => {
    await realAdmin('real@example.com');
    for (let i = 0; i < MAX_CONCURRENT_VERIFIES; i += 1) {
      expect(tryAcquireVerifySlot()).toBe(true);
    }
    try {
      const outcome = await signIn(contextFor(), {
        email: 'real@example.com',
        password: PASSWORD,
      });
      expect(outcome).toEqual({ kind: 'refused', message: SIGN_IN_REFUSED_MESSAGE });
      const [emails] = await client.sql`SELECT count(*)::int AS n FROM email_throttle`;
      expect((emails as { n: number }).n).toBe(0);
      expect(await sourceCount()).toBe(1); // a refused attempt counts
    } finally {
      for (let i = 0; i < MAX_CONCURRENT_VERIFIES; i += 1) {
        releaseVerifySlot();
      }
    }
    // Slots free again: the same attempt now succeeds.
    const retry = await signIn(contextFor(), {
      email: 'real@example.com',
      password: PASSWORD,
    });
    expect(retry.kind).toBe('success');
  });
});

describe('successes don’t count against the source', () => {
  it('a success gives its attempt back; a failure keeps it', async () => {
    await realAdmin('real@example.com');
    const success = await signIn(contextFor(), {
      email: 'real@example.com',
      password: PASSWORD,
    });
    expect(success.kind).toBe('success');
    expect(await sourceCount()).toBe(0);
    const failure = await signIn(contextFor(), {
      email: 'nobody@example.com',
      password: PASSWORD,
    });
    expect(failure).toEqual({ kind: 'refused', message: SIGN_IN_REFUSED_MESSAGE });
    expect(await sourceCount()).toBe(1);
  });

  it('a malformed email is refused without touching the store', async () => {
    const outcome = await signIn(contextFor(), {
      email: 'not an email',
      password: PASSWORD,
    });
    expect(outcome).toEqual({ kind: 'refused', message: SIGN_IN_REFUSED_MESSAGE });
    expect(await sourceCount()).toBe(0);
  });
});

describe('the dummy hash (FR-020 timing)', () => {
  it('has exactly the parameters of a real hash', async () => {
    const real = await hashPassword(PASSWORD);
    expect(parameters(await DUMMY_HASH)).toBe(parameters(real));
    expect(parameters(real)).toBe('$argon2id$v=19$m=19456,t=2,p=1');
  });
});
