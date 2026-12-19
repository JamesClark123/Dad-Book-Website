/**
 * Throttle persistence (T019a; FR-021): claim-then-verify under concurrent
 * attempts, persistence across a new connection ("restart"), the
 * expired-temporary-password neutrality, and the per-source hourly windows.
 */

import { sql as rawSql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbClient } from '../client.js';
import {
  claimEmailSlot,
  claimSourceAttempt,
  recordEmailFailure,
  recordEmailSuccess,
  refundSourceAttempt,
} from '../throttle.js';
import { claimPrune, PRUNE_INTERVAL_MS, resetPruneSchedule } from '../throttle-prune.js';
import { testClient, truncateAll } from './support/test-db.js';

const client: DbClient = testClient();

beforeEach(async () => {
  await truncateAll(client);
  resetPruneSchedule();
});

/** Claims `n` attempts in sequence; returns the last check. */
const claimTimes = async (n: number, buckets: readonly string[]) => {
  let last = await claimSourceAttempt(client.db, buckets);
  for (let i = 1; i < n; i += 1) {
    last = await claimSourceAttempt(client.db, buckets);
  }
  return last;
};

const bucketCount = async (bucket: string): Promise<number> => {
  const rows = (await client.db.execute(
    rawSql`SELECT count FROM source_throttle WHERE bucket = ${bucket}`,
  )) as unknown as { count: number }[];
  return rows[0]?.count ?? 0;
};

afterAll(async () => {
  await client.sql.end();
});

const EMAIL = 'owner@example.com';
const BUCKET_FOR_PRUNE = 'ip4:203.0.113.8';

describe('per-email claim-then-verify (research R7)', () => {
  it('concurrent attempts get exactly one password check per window', async () => {
    const claims = await Promise.all(
      Array.from({ length: 12 }, () => claimEmailSlot(client.db, EMAIL)),
    );
    const allowed = claims.filter((claim) => claim.allowed);
    expect(allowed).toHaveLength(1);
    const refused = claims.find((claim) => !claim.allowed);
    expect(refused).toMatchObject({ allowed: false });
    if (refused !== undefined && !refused.allowed) {
      expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    }
  });

  it('the delay grows with consecutive failures and caps at 10 s', async () => {
    // Drive five failures; each next claim must be refused immediately, with
    // the retry delay following the 1→2→4→8→10 schedule.
    const retries: number[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await client.db.execute(
        rawSql`UPDATE email_throttle SET not_before = now() WHERE email = ${EMAIL}`,
      );
      const claim = await claimEmailSlot(client.db, EMAIL);
      expect(claim.allowed).toBe(true);
      await recordEmailFailure(client.db, EMAIL);
      const refused = await claimEmailSlot(client.db, EMAIL);
      expect(refused.allowed).toBe(false);
      if (!refused.allowed) {
        retries.push(refused.retryAfterSeconds);
      }
    }
    expect(retries).toEqual([1, 2, 4, 8, 10]);
  });

  it('persists across a new connection — a restart resets nothing (FR-021)', async () => {
    await claimEmailSlot(client.db, EMAIL);
    await recordEmailFailure(client.db, EMAIL);
    const fresh = testClient();
    try {
      const claim = await claimEmailSlot(fresh.db, EMAIL);
      expect(claim.allowed).toBe(false);
    } finally {
      await fresh.sql.end();
    }
  });

  it('a success past the delay deletes the row, so a second device signs in at once', async () => {
    await claimEmailSlot(client.db, EMAIL);
    await recordEmailSuccess(client.db, EMAIL);
    const next = await claimEmailSlot(client.db, EMAIL);
    expect(next.allowed).toBe(true);
    await recordEmailSuccess(client.db, EMAIL);
    const rows = (await client.db.execute(
      rawSql`SELECT count(*)::int AS count FROM email_throttle WHERE email = ${EMAIL}`,
    )) as unknown as { count: number }[];
    expect(rows[0]?.count).toBe(0);
  });

  it('the expired-temporary-password outcome neither increments nor clears (T018)', async () => {
    await claimEmailSlot(client.db, EMAIL);
    // The caller does nothing for that outcome: the row stays with 0 failures.
    const rows = (await client.db.execute(
      rawSql`SELECT consecutive_failures FROM email_throttle WHERE email = ${EMAIL}`,
    )) as unknown as { consecutive_failures: number }[];
    expect(rows[0]?.consecutive_failures).toBe(0);
  });
});

describe('per-source hourly windows (FR-021)', () => {
  const BUCKET = 'ip4:203.0.113.7';

  it('admits 100 attempts, refuses the 101st, and stays blocked for the window', async () => {
    expect(await claimTimes(100, [BUCKET])).toEqual({ blocked: false });
    const blocked = await claimSourceAttempt(client.db, [BUCKET]); // crosses the cap
    expect(blocked.blocked).toBe(true);
    if (blocked.blocked) {
      expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
      expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(3600);
    }
    // Refused attempts still count.
    expect((await claimSourceAttempt(client.db, [BUCKET])).blocked).toBe(true);
    expect(await bucketCount(BUCKET)).toBe(102);
  });

  it('a concurrent burst is capped as it arrives, not after it drains', async () => {
    const checks = await Promise.all(
      Array.from({ length: 140 }, () => claimSourceAttempt(client.db, [BUCKET])),
    );
    expect(checks.filter((check) => !check.blocked)).toHaveLength(100);
    expect(await bucketCount(BUCKET)).toBe(140);
  });

  it('a refund takes back one attempt, never below zero', async () => {
    await claimTimes(3, [BUCKET]);
    await refundSourceAttempt(client.db, [BUCKET]);
    expect(await bucketCount(BUCKET)).toBe(2);
    await client.sql`UPDATE source_throttle SET count = 0 WHERE bucket = ${BUCKET}`;
    await refundSourceAttempt(client.db, [BUCKET]);
    expect(await bucketCount(BUCKET)).toBe(0);
    // Refunding a bucket that has no row is a no-op.
    await refundSourceAttempt(client.db, ['ip4:198.51.100.1']);
    expect(await bucketCount('ip4:198.51.100.1')).toBe(0);
  });

  it('blocks lift when the window ends (time-based recovery only)', async () => {
    await claimTimes(101, [BUCKET]);
    await client.db.execute(
      rawSql`UPDATE source_throttle
             SET window_start = now() - interval '61 minutes',
                 blocked_until = now() - interval '1 minute'
             WHERE bucket = ${BUCKET}`,
    );
    // The next attempt starts a fresh window and is admitted.
    expect(await claimSourceAttempt(client.db, [BUCKET])).toEqual({ blocked: false });
    expect(await bucketCount(BUCKET)).toBe(1);
  });

  it('an IPv6 attempt counts against its /64, /56, and /48 together, with their own caps', async () => {
    const buckets = [
      'ip6-64:2001:0db8:abcd:1234',
      'ip6-56:2001:0db8:abcd:12',
      'ip6-48:2001:0db8:abcd',
    ];
    // /64 (cap 100) blocks on the 101st; /56 (150) and /48 (250) don't yet.
    expect((await claimTimes(101, buckets)).blocked).toBe(true);
    const rows = await client.sql<{ bucket: string; blocked: boolean }[]>`
      SELECT bucket, blocked_until IS NOT NULL AS blocked FROM source_throttle`;
    const blocked = Object.fromEntries(rows.map((row) => [row.bucket, row.blocked]));
    expect(blocked).toEqual({
      [buckets[0] ?? '']: true,
      [buckets[1] ?? '']: false,
      [buckets[2] ?? '']: false,
    });
    // Another /64 in the same /56 is admitted.
    const sibling = ['ip6-64:2001:0db8:abcd:1235', buckets[1] ?? '', buckets[2] ?? ''];
    expect(await claimSourceAttempt(client.db, sibling)).toEqual({ blocked: false });
  });

  it('manual retrying (~36 attempts) never blocks a source (FR-021)', async () => {
    expect(await claimTimes(36, [BUCKET])).toEqual({ blocked: false });
  });

  it('an attempt with no buckets never blocks', async () => {
    expect(await claimSourceAttempt(client.db, [])).toEqual({ blocked: false });
  });
});

describe('opportunistic prunes are rate-limited', () => {
  it('claimPrune admits one prune per kind per interval', () => {
    expect(claimPrune('session', 1_000)).toBe(true);
    expect(claimPrune('session', 1_000 + PRUNE_INTERVAL_MS - 1)).toBe(false);
    expect(claimPrune('email-throttle', 1_000)).toBe(true);
    expect(claimPrune('session', 1_000 + PRUNE_INTERVAL_MS)).toBe(true);
  });

  it('a failure prunes day-old email rows (made-up emails pile up otherwise)', async () => {
    await client.sql`INSERT INTO email_throttle (email, consecutive_failures, not_before, updated_at)
      VALUES ('stale@example.com', 1, now() - interval '2 days', now() - interval '2 days')`;
    await claimEmailSlot(client.db, EMAIL);
    await recordEmailFailure(client.db, EMAIL);
    const rows = await client.sql`SELECT email FROM email_throttle ORDER BY email`;
    expect(rows.map((row) => (row as { email: string }).email)).toEqual([EMAIL]);
    // Rate-limited: a second stale row survives until the next interval.
    await client.sql`INSERT INTO email_throttle (email, consecutive_failures, not_before, updated_at)
      VALUES ('stale2@example.com', 1, now() - interval '2 days', now() - interval '2 days')`;
    await recordEmailSuccess(client.db, EMAIL);
    const after = await client.sql`SELECT email FROM email_throttle`;
    expect(after.map((row) => (row as { email: string }).email)).toEqual([
      'stale2@example.com',
    ]);
  });

  it('a source attempt prunes long-idle windows', async () => {
    await client.sql`INSERT INTO source_throttle (bucket, window_start, count, blocked_until)
      VALUES ('ip4:192.0.2.1', now() - interval '3 hours', 5, NULL)`;
    await claimSourceAttempt(client.db, [BUCKET_FOR_PRUNE]);
    const rows = await client.sql`SELECT bucket FROM source_throttle`;
    expect(rows.map((row) => (row as { bucket: string }).bucket)).toEqual([
      BUCKET_FOR_PRUNE,
    ]);
  });
});

describe('the delay exponent is capped before power()', () => {
  it('a 31+ failure count can never overflow int4 and lock the email out', async () => {
    const email = 'overflow@example.com';
    await client.sql`INSERT INTO email_throttle
      (email, consecutive_failures, not_before, updated_at)
      VALUES (${email}, 31, now() - interval '1 second', now())`;
    // Uncapped, power(2, 31)::int raises "integer out of range" and every
    // later attempt for this email 500s forever (permanent lockout DoS).
    const claim = await claimEmailSlot(client.db, email);
    expect(claim.allowed).toBe(true);
    await expect(recordEmailFailure(client.db, email)).resolves.toBeUndefined();
    const [row] = await client.sql`SELECT consecutive_failures,
      CEIL(EXTRACT(EPOCH FROM (not_before - now())))::int AS delay
      FROM email_throttle WHERE email = ${email}`;
    expect(row).toMatchObject({ consecutive_failures: 32 });
    expect((row as { delay: number }).delay).toBeLessThanOrEqual(10);
  });
});
