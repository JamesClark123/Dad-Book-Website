/**
 * Admin accounts and sessions (T017): create/remove/set-password with the
 * FR-019 last-admin recount under `FOR UPDATE` locks, same-transaction
 * session termination (FR-018c — the explicit delete is the sole
 * enforcement for password changes and must never be refactored away), and
 * opaque-token session rows validated by `token_hash` with the 72 h
 * temporary-password expiry applied only when `temp_password_set_at` is set
 * (seeded passwords don't expire).
 */

import { and, eq, gt, lt, sql as rawSql } from 'drizzle-orm';
import type { Db } from './client.js';
import { adminAccount, session } from './schema/index.js';

export type AdminAccountRow = typeof adminAccount.$inferSelect;

export const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
export const TEMP_PASSWORD_LIFETIME_MS = 72 * 60 * 60 * 1000;

export type AccountResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

export const LAST_ADMIN_MESSAGE =
  'That would leave no admin who has set their own password — have the other admin sign in and choose a password first (FR-019).';

export const findAccountByEmail = async (
  db: Db,
  email: string,
): Promise<AdminAccountRow | null> => {
  const [row] = await db.select().from(adminAccount).where(eq(adminAccount.email, email));
  return row ?? null;
};

export const listAdmins = async (db: Db): Promise<readonly AdminAccountRow[]> =>
  db.select().from(adminAccount).orderBy(adminAccount.createdAt);

export const countAdmins = async (db: Db): Promise<number> => {
  const [row] = await db
    .select({ count: rawSql<number>`count(*)::int` })
    .from(adminAccount);
  return row?.count ?? 0;
};

/** Admin-panel "add admin" (FR-018d markers; the 72 h clock starts now). */
export const createAdmin = async (
  db: Db,
  input: { readonly email: string; readonly passwordHash: string },
): Promise<AccountResult> => {
  try {
    await db.insert(adminAccount).values({
      email: input.email,
      passwordHash: input.passwordHash,
      passwordSelfSet: false,
      mustChangePassword: true,
      tempPasswordSetAt: new Date(),
    });
    return { ok: true };
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).code;
    const causeCode = (error as { cause?: { code?: string } }).cause?.code;
    if (code === '23505' || causeCode === '23505') {
      return { ok: false, message: 'An admin with that email already exists.' };
    }
    throw error;
  }
};

/** Locks every account row and counts self-set admins, excluding `except`. */
const lockAndCountSelfSet = async (tx: Db, exceptId: string): Promise<number> => {
  const rows = (await tx.execute(
    rawSql`SELECT id, password_self_set FROM admin_account FOR UPDATE`,
  )) as unknown as { id: string; password_self_set: boolean }[];
  return rows.filter((row) => row.password_self_set && row.id !== exceptId).length;
};

/** Remove an admin (FR-019 recount; sessions die via the FK cascade). */
export const removeAdmin = async (db: Db, accountId: string): Promise<AccountResult> =>
  db.transaction(async (tx) => {
    const remaining = await lockAndCountSelfSet(tx, accountId);
    if (remaining === 0) {
      return { ok: false, message: LAST_ADMIN_MESSAGE };
    }
    const deleted = await tx
      .delete(adminAccount)
      .where(eq(adminAccount.id, accountId))
      .returning({ id: adminAccount.id });
    if (deleted.length === 0) {
      return { ok: false, message: 'That admin no longer exists.' };
    }
    return { ok: true };
  });

/**
 * Another admin sets this account's password (FR-018b/c/d): temporary
 * markers, the recount (the target stops counting as self-set), and the
 * same-transaction session delete.
 */
export const setTemporaryPassword = async (
  db: Db,
  input: { readonly accountId: string; readonly passwordHash: string },
): Promise<AccountResult> =>
  db.transaction(async (tx) => {
    const remaining = await lockAndCountSelfSet(tx, input.accountId);
    if (remaining === 0) {
      return { ok: false, message: LAST_ADMIN_MESSAGE };
    }
    const updated = await tx
      .update(adminAccount)
      .set({
        passwordHash: input.passwordHash,
        passwordSelfSet: false,
        mustChangePassword: true,
        tempPasswordSetAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(adminAccount.id, input.accountId))
      .returning({ id: adminAccount.id });
    if (updated.length === 0) {
      return { ok: false, message: 'That admin no longer exists.' };
    }
    await tx.delete(session).where(eq(session.adminAccountId, input.accountId));
    return { ok: true };
  });

export type OwnPasswordChangeResult =
  | { readonly ok: true }
  /** The submitting session ended, or the verified hash was replaced. */
  | { readonly ok: false; readonly reason: 'session-ended' };

const SESSION_ENDED = { ok: false, reason: 'session-ended' } as const;

/**
 * Locks the account's own row. Every transaction that touches both an
 * account and its sessions locks the account FIRST (`removeAdmin` and
 * `setTemporaryPassword` lock every account row, then delete sessions), so
 * the two orders can't cross and deadlock (40P01).
 */
const lockAccount = async (tx: Db, accountId: string): Promise<void> => {
  await tx
    .select({ id: adminAccount.id })
    .from(adminAccount)
    .where(eq(adminAccount.id, accountId))
    .for('update');
};

/** Locks the submitting session's row; false when it ended or expired. */
const lockLiveSession = async (
  tx: Db,
  accountId: string,
  tokenHash: string,
): Promise<boolean> => {
  const rows = await tx
    .select({ id: session.id })
    .from(session)
    .where(
      and(
        eq(session.tokenHash, tokenHash),
        eq(session.adminAccountId, accountId),
        gt(session.expiresAt, rawSql`now()`),
      ),
    )
    .for('update');
  return rows.length > 0;
};

/** Session expiry is computed (and checked) on the database's clock. */
const insertSession = async (
  db: Db,
  accountId: string,
  tokenHash: string,
): Promise<void> => {
  await db.insert(session).values({
    adminAccountId: accountId,
    tokenHash,
    expiresAt: rawSql`now() + make_interval(secs => ${SESSION_LIFETIME_MS / 1000})`,
  });
};

/**
 * The owner completes a (possibly forced) password change (FR-018c/d):
 * self-set markers, every session of the account deleted, and the
 * submitting client's fresh session issued in the same transaction
 * (rotation — a hijacked parallel session dies with the change).
 * Compare-and-swap: it applies only while the submitting session still
 * exists and the stored hash is still the one just verified, so a reset by
 * another admin in between (which replaces the hash and deletes this
 * account's sessions) is never silently undone. Lock order: the account
 * row, then the session row (see `lockAccount`).
 */
export const completeOwnPasswordChange = async (
  db: Db,
  input: {
    readonly accountId: string;
    readonly verifiedPasswordHash: string;
    readonly currentSessionTokenHash: string;
    readonly passwordHash: string;
    readonly newSessionTokenHash: string;
  },
): Promise<OwnPasswordChangeResult> =>
  db.transaction(async (tx) => {
    await lockAccount(tx, input.accountId);
    if (!(await lockLiveSession(tx, input.accountId, input.currentSessionTokenHash))) {
      return SESSION_ENDED;
    }
    const updated = await tx
      .update(adminAccount)
      .set({
        passwordHash: input.passwordHash,
        passwordSelfSet: true,
        mustChangePassword: false,
        tempPasswordSetAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(adminAccount.id, input.accountId),
          eq(adminAccount.passwordHash, input.verifiedPasswordHash),
        ),
      )
      .returning({ id: adminAccount.id });
    if (updated.length === 0) {
      return SESSION_ENDED;
    }
    await tx.delete(session).where(eq(session.adminAccountId, input.accountId));
    await insertSession(tx, input.accountId, input.newSessionTokenHash);
    return { ok: true } as const;
  });

/**
 * A sign-in's new session. Expired rows are pruned here — sign-ins are
 * rare and throttled — rather than on every request.
 */
export const createSession = async (
  db: Db,
  input: { readonly accountId: string; readonly tokenHash: string },
): Promise<void> => {
  await insertSession(db, input.accountId, input.tokenHash);
  await db.delete(session).where(lt(session.expiresAt, rawSql`now()`));
};

export interface ValidatedSession {
  readonly accountId: string;
  readonly email: string;
  /** Read at check time, so another admin's reset takes effect immediately. */
  readonly mustChangePassword: boolean;
}

/** `last_seen_at` is informational: refreshed at most this often. */
export const LAST_SEEN_RESOLUTION_SECONDS = 60;

/**
 * Validates a session by token hash, with expiry checked on the database's
 * clock. One indexed read per request; the only write is the `last_seen_at`
 * refresh, at most once a minute per session, so a junk cookie costs one
 * lookup and no writes. Expired rows are pruned by `createSession`.
 */
export const validateSession = async (
  db: Db,
  tokenHash: string,
): Promise<ValidatedSession | null> => {
  const [row] = await db
    .select({
      accountId: adminAccount.id,
      email: adminAccount.email,
      mustChangePassword: adminAccount.mustChangePassword,
      sessionId: session.id,
      lastSeenStale: rawSql<boolean>`${session.lastSeenAt} < now() - make_interval(secs => ${LAST_SEEN_RESOLUTION_SECONDS})`,
    })
    .from(session)
    .innerJoin(adminAccount, eq(session.adminAccountId, adminAccount.id))
    .where(and(eq(session.tokenHash, tokenHash), gt(session.expiresAt, rawSql`now()`)));
  if (row === undefined) {
    return null;
  }
  if (row.lastSeenStale) {
    await db
      .update(session)
      .set({ lastSeenAt: rawSql`now()` })
      .where(eq(session.id, row.sessionId));
  }
  return {
    accountId: row.accountId,
    email: row.email,
    mustChangePassword: row.mustChangePassword,
  };
};

export const deleteSessionByTokenHash = async (
  db: Db,
  tokenHash: string,
): Promise<void> => {
  await db.delete(session).where(eq(session.tokenHash, tokenHash));
};

/** FR-018d: a temporary password stops working 72 h after it was set. */
export const isTempPasswordExpired = (
  account: Pick<AdminAccountRow, 'tempPasswordSetAt'>,
  now = new Date(),
): boolean =>
  account.tempPasswordSetAt !== null &&
  now.getTime() - account.tempPasswordSetAt.getTime() > TEMP_PASSWORD_LIFETIME_MS;
