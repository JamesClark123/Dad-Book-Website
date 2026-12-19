/**
 * Sign-in throttle persistence (T018; FR-021; research R7): counts are rows
 * so they survive restarts and bind every server. The per-email delay slot
 * is claimed atomically BEFORE Argon2 runs (one password check per window
 * under concurrency); per-source hourly windows cap attempts per bucket,
 * and each attempt is counted up front by one atomic increment-and-check,
 * so a concurrent burst can't slip past a read-only check. The prunes are
 * opportunistic and rate-limited (throttle-prune.ts). The policy math
 * (delays, caps, buckets) lives in `@tms/domain`.
 */

import { capForBucket, DELAY_CAP_SECONDS } from '@tms/domain';
import { sql as rawSql } from 'drizzle-orm';
import type { Db } from './client.js';
import { claimPrune } from './throttle-prune.js';

export type EmailClaim =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly retryAfterSeconds: number };

/**
 * Claim-then-verify (research R7): one atomic upsert that advances
 * `not_before` when the slot is free, so 50 parallel attempts fired as the
 * delay expires get one password check. The advance assumes the attempt
 * will fail (delay for failures + 1); a success deletes the row.
 */
export const claimEmailSlot = async (db: Db, email: string): Promise<EmailClaim> => {
  const rows = (await db.execute(
    rawSql`
      INSERT INTO email_throttle (email, consecutive_failures, not_before, updated_at)
      VALUES (
        ${email},
        0,
        now() + make_interval(secs => 1),
        now()
      )
      ON CONFLICT (email) DO UPDATE SET
        not_before = now() + make_interval(secs =>
          -- The exponent is capped BEFORE power(): 2^4 already exceeds the
          -- 10 s delay cap, and an uncapped count overflows int4 at 31
          -- failures, which would 500 (and so lock out) that email forever.
          LEAST(power(2, LEAST(email_throttle.consecutive_failures, 4))::int, ${DELAY_CAP_SECONDS})
        ),
        updated_at = now()
      WHERE email_throttle.not_before <= now()
      RETURNING email
    `,
  )) as unknown as { email: string }[];
  if (rows.length > 0) {
    return { allowed: true };
  }
  const [pending] = (await db.execute(
    rawSql`SELECT GREATEST(1, CEIL(EXTRACT(EPOCH FROM (not_before - now()))))::int AS retry
           FROM email_throttle WHERE email = ${email}`,
  )) as unknown as { retry: number }[];
  return { allowed: false, retryAfterSeconds: pending?.retry ?? 1 };
};

/** Rows idle for a day are pruned, at most once a minute per process. */
const pruneEmailThrottle = async (db: Db): Promise<void> => {
  if (!claimPrune('email-throttle')) {
    return;
  }
  await db.execute(
    rawSql`DELETE FROM email_throttle WHERE updated_at < now() - interval '1 day'`,
  );
};

/** A failed check: the count grows (the claim already advanced `not_before`). */
export const recordEmailFailure = async (db: Db, email: string): Promise<void> => {
  await db.execute(
    rawSql`
      UPDATE email_throttle SET
        consecutive_failures = consecutive_failures + 1,
        not_before = now() + make_interval(secs =>
          LEAST(power(2, LEAST(consecutive_failures, 4))::int, ${DELAY_CAP_SECONDS})
        ),
        updated_at = now()
      WHERE email = ${email}
    `,
  );
  // Every made-up email leaves a row, so failures prune too.
  await pruneEmailThrottle(db);
};

/**
 * A success past the delay deletes the row — the count and any residual
 * `not_before` from the successful attempt's own claim clear together, so a
 * second device signs in immediately after (data-model.md).
 */
export const recordEmailSuccess = async (db: Db, email: string): Promise<void> => {
  await db.execute(rawSql`DELETE FROM email_throttle WHERE email = ${email}`);
  await pruneEmailThrottle(db);
};

export type SourceCheck =
  | { readonly blocked: false }
  | { readonly blocked: true; readonly retryAfterSeconds: number };

interface SourceRow {
  readonly blocked: boolean;
  readonly retry: number;
}

/**
 * One bucket's increment-and-check (fixed 1-hour windows) in a single
 * upsert. Crossing the cap blocks the bucket until its window ends; an
 * expired window starts over at 1.
 */
const countSourceAttempt = async (db: Db, bucket: string): Promise<SourceRow> => {
  const cap = capForBucket(bucket);
  const rows = (await db.execute(
    rawSql`
      INSERT INTO source_throttle (bucket, window_start, count, blocked_until)
      VALUES (${bucket}, now(), 1, NULL)
      ON CONFLICT (bucket) DO UPDATE SET
        window_start = CASE
          WHEN source_throttle.window_start < now() - interval '1 hour' THEN now()
          ELSE source_throttle.window_start
        END,
        count = CASE
          WHEN source_throttle.window_start < now() - interval '1 hour' THEN 1
          ELSE source_throttle.count + 1
        END,
        blocked_until = CASE
          WHEN source_throttle.window_start < now() - interval '1 hour' THEN NULL
          WHEN source_throttle.count + 1 > ${cap}
            THEN source_throttle.window_start + interval '1 hour'
          ELSE source_throttle.blocked_until
        END
      RETURNING
        COALESCE(blocked_until > now(), false) AS blocked,
        COALESCE(CEIL(EXTRACT(EPOCH FROM (blocked_until - now())))::int, 0) AS retry
    `,
  )) as unknown as SourceRow[];
  // An upsert with RETURNING always yields exactly one row.
  return rows[0] as SourceRow;
};

/** Long-idle windows are pruned, at most once a minute per process. */
const pruneSourceThrottle = async (db: Db): Promise<void> => {
  if (!claimPrune('source-throttle')) {
    return;
  }
  await db.execute(
    rawSql`DELETE FROM source_throttle
           WHERE window_start < now() - interval '2 hours'
             AND (blocked_until IS NULL OR blocked_until < now())`,
  );
};

const toSourceCheck = (rows: readonly SourceRow[]): SourceCheck => {
  const blocked = rows.filter((row) => row.blocked);
  if (blocked.length === 0) {
    return { blocked: false };
  }
  return {
    blocked: true,
    retryAfterSeconds: Math.max(...blocked.map((row) => row.retry), 1),
  };
};

/**
 * Counts this attempt against every bucket of its source, then reports
 * whether any bucket is over its cap (FR-021). Every attempt counts —
 * refused ones included — and is counted before any other work, so a
 * concurrent burst is capped as it arrives, not after it drains.
 * `refundSourceAttempt` gives the attempt back when it turns out not to
 * count (a success, or the expired-temporary-password outcome).
 */
export const claimSourceAttempt = async (
  db: Db,
  buckets: readonly string[],
): Promise<SourceCheck> => {
  const rows: SourceRow[] = [];
  for (const bucket of buckets) {
    rows.push(await countSourceAttempt(db, bucket));
  }
  await pruneSourceThrottle(db);
  return toSourceCheck(rows);
};

/**
 * Takes back one claimed attempt (successes don't count, FR-021). Never
 * below zero, in case the window rolled over in between; a block already
 * set stays until its window ends.
 */
export const refundSourceAttempt = async (
  db: Db,
  buckets: readonly string[],
): Promise<void> => {
  for (const bucket of buckets) {
    await db.execute(
      rawSql`UPDATE source_throttle SET count = GREATEST(count - 1, 0)
             WHERE bucket = ${bucket}`,
    );
  }
};
