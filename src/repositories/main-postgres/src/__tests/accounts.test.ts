/**
 * Accounts and sessions (T019a): the FR-019/FR-019a last-admin rule under
 * real concurrency, FR-018c same-transaction session termination, the 72 h
 * temporary-password rule with the seeded-password exemption, and session
 * validation by token hash.
 */

import { sql as rawSql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  completeOwnPasswordChange,
  countAdmins,
  createAdmin,
  createSession,
  deleteSessionByTokenHash,
  findAccountByEmail,
  isTempPasswordExpired,
  LAST_ADMIN_MESSAGE,
  listAdmins,
  removeAdmin,
  setTemporaryPassword,
  validateSession,
} from '../accounts.js';
import type { DbClient } from '../client.js';
import { seedStore } from '../seed.js';
import { testClient, truncateAll } from './support/test-db.js';

const client: DbClient = testClient();

beforeEach(async () => {
  await truncateAll(client);
});

afterAll(async () => {
  await client.sql.end();
});

const HASH = 'argon2id-placeholder-hash';

const makeSelfSetAdmin = async (email: string): Promise<string> => {
  await createAdmin(client.db, { email, passwordHash: HASH });
  const account = await findAccountByEmail(client.db, email);
  if (account === null) {
    throw new Error('fixture admin missing');
  }
  await createSession(client.db, { accountId: account.id, tokenHash: `temp-${email}` });
  const done = await completeOwnPasswordChange(client.db, {
    accountId: account.id,
    verifiedPasswordHash: HASH,
    currentSessionTokenHash: `temp-${email}`,
    passwordHash: HASH,
    newSessionTokenHash: `token-${email}`,
  });
  expect(done.ok).toBe(true);
  return account.id;
};

const sessionCount = async (tokenHash: string): Promise<number> => {
  const rows = (await client.db.execute(
    rawSql`SELECT count(*)::int AS count FROM session WHERE token_hash = ${tokenHash}`,
  )) as unknown as { count: number }[];
  return rows[0]?.count ?? -1;
};

describe('the last-admin rule (FR-019)', () => {
  it('refuses removing the only self-set admin', async () => {
    const id = await makeSelfSetAdmin('a@example.com');
    const result = await removeAdmin(client.db, id);
    expect(result).toEqual({ ok: false, message: LAST_ADMIN_MESSAGE });
    expect(await countAdmins(client.db)).toBe(1);
  });

  it('a temp-password admin does not count toward the rule', async () => {
    const selfSet = await makeSelfSetAdmin('a@example.com');
    await createAdmin(client.db, { email: 'temp@example.com', passwordHash: HASH });
    // Removing the self-set one would leave only the temp admin: refused.
    expect((await removeAdmin(client.db, selfSet)).ok).toBe(false);
    // Removing the temp one is fine.
    const temp = await findAccountByEmail(client.db, 'temp@example.com');
    expect((await removeAdmin(client.db, temp?.id ?? '')).ok).toBe(true);
  });

  it('two concurrent removals of each other leave one self-set admin (FR-019a)', async () => {
    const a = await makeSelfSetAdmin('a@example.com');
    const b = await makeSelfSetAdmin('b@example.com');
    const [first, second] = await Promise.all([
      removeAdmin(client.db, a),
      removeAdmin(client.db, b),
    ]);
    const outcomes = [first.ok, second.ok].sort();
    expect(outcomes).toEqual([false, true]);
    const remaining = await listAdmins(client.db);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.passwordSelfSet).toBe(true);
  });

  it('a mutual set-password race leaves one self-set admin (FR-019a)', async () => {
    const a = await makeSelfSetAdmin('a@example.com');
    const b = await makeSelfSetAdmin('b@example.com');
    const [first, second] = await Promise.all([
      setTemporaryPassword(client.db, { accountId: b, passwordHash: HASH }),
      setTemporaryPassword(client.db, { accountId: a, passwordHash: HASH }),
    ]);
    expect([first.ok, second.ok].sort()).toEqual([false, true]);
    const selfSet = (await listAdmins(client.db)).filter((row) => row.passwordSelfSet);
    expect(selfSet).toHaveLength(1);
  });
});

describe('session termination (FR-018c)', () => {
  it('setting another admin’s password ends their sessions in the same transaction', async () => {
    const a = await makeSelfSetAdmin('a@example.com');
    const b = await makeSelfSetAdmin('b@example.com');
    await createSession(client.db, { accountId: b, tokenHash: 'b-live-token' });
    expect(await validateSession(client.db, 'b-live-token')).not.toBeNull();
    const result = await setTemporaryPassword(client.db, {
      accountId: b,
      passwordHash: HASH,
    });
    expect(result.ok).toBe(true);
    expect(await validateSession(client.db, 'b-live-token')).toBeNull();
    // Their account carries the FR-018d markers now.
    const account = await findAccountByEmail(client.db, 'b@example.com');
    expect(account?.mustChangePassword).toBe(true);
    expect(account?.passwordSelfSet).toBe(false);
    expect(account?.tempPasswordSetAt).not.toBeNull();
    expect(a).toBeTruthy();
  });

  it('completing a password change deletes every session and issues the fresh one (rotation)', async () => {
    const id = await makeSelfSetAdmin('a@example.com');
    await createSession(client.db, { accountId: id, tokenHash: 'old-tab' });
    await createSession(client.db, { accountId: id, tokenHash: 'hijacked' });
    const done = await completeOwnPasswordChange(client.db, {
      accountId: id,
      verifiedPasswordHash: HASH,
      currentSessionTokenHash: 'old-tab',
      passwordHash: 'new-hash',
      newSessionTokenHash: 'fresh-token',
    });
    expect(done.ok).toBe(true);
    expect(await validateSession(client.db, 'old-tab')).toBeNull();
    expect(await validateSession(client.db, 'hijacked')).toBeNull();
    expect(await validateSession(client.db, 'fresh-token')).toMatchObject({
      accountId: id,
      mustChangePassword: false,
    });
  });

  it('removal cascades sessions via the FK', async () => {
    await makeSelfSetAdmin('keeper@example.com');
    const id = await makeSelfSetAdmin('leaver@example.com');
    await createSession(client.db, { accountId: id, tokenHash: 'leaver-token' });
    expect((await removeAdmin(client.db, id)).ok).toBe(true);
    expect(await validateSession(client.db, 'leaver-token')).toBeNull();
  });
});

describe('sessions', () => {
  it('validates by token hash, reads must_change_password at check time, and signs out', async () => {
    await createAdmin(client.db, { email: 'x@example.com', passwordHash: HASH });
    const account = await findAccountByEmail(client.db, 'x@example.com');
    const id = account?.id ?? '';
    await createSession(client.db, { accountId: id, tokenHash: 'tok' });
    expect(await validateSession(client.db, 'tok')).toMatchObject({
      accountId: id,
      email: 'x@example.com',
      mustChangePassword: true,
    });
    await deleteSessionByTokenHash(client.db, 'tok');
    expect(await validateSession(client.db, 'tok')).toBeNull();
  });

  it('refuses expired sessions, and the next sign-in prunes them', async () => {
    const id = await makeSelfSetAdmin('x@example.com');
    await createSession(client.db, { accountId: id, tokenHash: 'expired' });
    await client.db.execute(
      rawSql`UPDATE session SET expires_at = now() - interval '1 minute'
             WHERE token_hash = 'expired'`,
    );
    expect(await validateSession(client.db, 'expired')).toBeNull();
    // Validation no longer deletes on every request…
    expect(await sessionCount('expired')).toBe(1);
    // …a sign-in does.
    await createSession(client.db, { accountId: id, tokenHash: 'next-sign-in' });
    expect(await sessionCount('expired')).toBe(0);
  });

  it('expiry is set and checked on the database clock (30 days)', async () => {
    const id = await makeSelfSetAdmin('x@example.com');
    await createSession(client.db, { accountId: id, tokenHash: 'clock' });
    const [row] = await client.sql`SELECT
      round(EXTRACT(EPOCH FROM (expires_at - now())) / 86400)::int AS days
      FROM session WHERE token_hash = 'clock'`;
    expect((row as { days: number }).days).toBe(30);
  });

  it('a junk token costs a read and no writes', async () => {
    const queries: string[] = [];
    const observed = testClient((query) => queries.push(query));
    try {
      expect(await validateSession(observed.db, 'junk')).toBeNull();
    } finally {
      await observed.sql.end();
    }
    // The driver's debug hook can report a query more than once (prepare +
    // execute); what matters is that every one of them is a read.
    expect(queries.length).toBeGreaterThan(0);
    expect(queries.every((query) => /^select/i.test(query.trim()))).toBe(true);
  });

  it('refreshes last_seen_at at most once a minute', async () => {
    const id = await makeSelfSetAdmin('x@example.com');
    await createSession(client.db, { accountId: id, tokenHash: 'seen' });
    const queries: string[] = [];
    const observed = testClient((query) => queries.push(query));
    try {
      await validateSession(observed.db, 'seen');
      expect(queries.some((query) => /^update/i.test(query))).toBe(false);
      await client.sql`UPDATE session SET last_seen_at = now() - interval '2 minutes'
        WHERE token_hash = 'seen'`;
      await validateSession(observed.db, 'seen');
      expect(queries.filter((query) => /^update/i.test(query))).toHaveLength(1);
    } finally {
      await observed.sql.end();
    }
    const [row] =
      await client.sql`SELECT last_seen_at > now() - interval '1 minute' AS fresh
      FROM session WHERE token_hash = 'seen'`;
    expect((row as { fresh: boolean }).fresh).toBe(true);
  });
});

const change = (id: string, current: string, verified = HASH) =>
  completeOwnPasswordChange(client.db, {
    accountId: id,
    verifiedPasswordHash: verified,
    currentSessionTokenHash: current,
    passwordHash: 'b-own-new-hash',
    newSessionTokenHash: 'b-fresh',
  });

describe('own password change is a compare-and-swap (FR-018c, FR-019a)', () => {
  it('a reset by another admin after verification is not undone', async () => {
    await makeSelfSetAdmin('a@example.com');
    const b = await makeSelfSetAdmin('b@example.com');
    await createSession(client.db, { accountId: b, tokenHash: 'b-tab' });
    // B's current password (HASH) has been verified; A resets B now.
    await setTemporaryPassword(client.db, {
      accountId: b,
      passwordHash: 'a-chosen-temp',
    });
    expect(await change(b, 'b-tab')).toEqual({ ok: false, reason: 'session-ended' });
    const account = await findAccountByEmail(client.db, 'b@example.com');
    expect(account).toMatchObject({
      passwordHash: 'a-chosen-temp',
      mustChangePassword: true,
      passwordSelfSet: false,
    });
    expect(await validateSession(client.db, 'b-fresh')).toBeNull();
  });

  it('a hash changed underneath (session intact) is refused too', async () => {
    const b = await makeSelfSetAdmin('b@example.com');
    await createSession(client.db, { accountId: b, tokenHash: 'b-tab' });
    expect(await change(b, 'b-tab', 'some-older-hash')).toEqual({
      ok: false,
      reason: 'session-ended',
    });
    expect(await validateSession(client.db, 'b-tab')).not.toBeNull();
  });

  it('an ended or expired submitting session is refused', async () => {
    const b = await makeSelfSetAdmin('b@example.com');
    expect(await change(b, 'never-existed')).toEqual({
      ok: false,
      reason: 'session-ended',
    });
    await createSession(client.db, { accountId: b, tokenHash: 'b-old' });
    await client.sql`UPDATE session SET expires_at = now() - interval '1 second'
      WHERE token_hash = 'b-old'`;
    expect(await change(b, 'b-old')).toEqual({ ok: false, reason: 'session-ended' });
  });
});

describe('the 72 h temporary-password rule (FR-018d)', () => {
  it('passwords set by another admin expire after 72 h', async () => {
    await makeSelfSetAdmin('keeper@example.com');
    const id = await makeSelfSetAdmin('target@example.com');
    await setTemporaryPassword(client.db, { accountId: id, passwordHash: HASH });
    const account = await findAccountByEmail(client.db, 'target@example.com');
    expect(account).not.toBeNull();
    if (account !== null) {
      expect(isTempPasswordExpired(account)).toBe(false);
      const later = new Date(Date.now() + 73 * 60 * 60 * 1000);
      expect(isTempPasswordExpired(account, later)).toBe(true);
    }
  });

  it('the seeded password never expires (temp_password_set_at stays NULL)', async () => {
    const seeded = await seedStore(client.db, {
      email: 'owner@example.com',
      passwordHash: HASH,
    });
    expect(seeded.ok).toBe(true);
    const account = await findAccountByEmail(client.db, 'owner@example.com');
    expect(account?.tempPasswordSetAt).toBeNull();
    expect(account?.mustChangePassword).toBe(true);
    if (account !== null && account !== undefined) {
      const years = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
      expect(isTempPasswordExpired(account, years)).toBe(false);
    }
  });

  it('createAdmin starts the 72 h clock', async () => {
    await createAdmin(client.db, { email: 'new@example.com', passwordHash: HASH });
    const account = await findAccountByEmail(client.db, 'new@example.com');
    expect(account?.tempPasswordSetAt).not.toBeNull();
  });

  it('acting on a nonexistent account refuses cleanly', async () => {
    await makeSelfSetAdmin('keeper@example.com');
    const ghost = '00000000-0000-4000-8000-000000000000';
    expect((await removeAdmin(client.db, ghost)).ok).toBe(false);
    expect(
      (await setTemporaryPassword(client.db, { accountId: ghost, passwordHash: HASH }))
        .ok,
    ).toBe(false);
    expect(
      (
        await completeOwnPasswordChange(client.db, {
          accountId: ghost,
          verifiedPasswordHash: HASH,
          currentSessionTokenHash: 'ghost-session',
          passwordHash: HASH,
          newSessionTokenHash: 'ghost-token',
        })
      ).ok,
    ).toBe(false);
  });

  it('duplicate emails are refused with a message', async () => {
    await createAdmin(client.db, { email: 'dup@example.com', passwordHash: HASH });
    const again = await createAdmin(client.db, {
      email: 'dup@example.com',
      passwordHash: HASH,
    });
    expect(again.ok).toBe(false);
  });
});

type TestDb = DbClient['db'];

/** Resolves once some backend in this database is waiting on a row lock. */
const untilALockWaiter = async (): Promise<void> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const [row] = await client.sql`SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if ((row as { waiting: number }).waiting > 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('no backend ever waited on a lock');
};

/** A pause point: `reached` resolves when a query arrives, `release` lets it run. */
interface Pause {
  readonly reached: Promise<void>;
  readonly arrive: () => void;
  readonly released: Promise<void>;
  readonly release: () => void;
}

const settable = (): { promise: Promise<void>; resolve: () => void } => {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const makePause = (): Pause => {
  const reached = settable();
  const released = settable();
  return {
    reached: reached.promise,
    arrive: reached.resolve,
    released: released.promise,
    release: released.resolve,
  };
};

/** Holds a query builder's execution at `pause` (patches its `execute`,
 * which drizzle's awaited query promise calls). */
const holdAt = <T extends object>(query: T, pause: Pause): T => {
  const executable = query as unknown as { execute: (...args: unknown[]) => unknown };
  const original = executable.execute.bind(query);
  executable.execute = (...args: unknown[]) => {
    pause.arrive();
    return pause.released.then(() => original(...args));
  };
  return query;
};

/** A transaction whose `UPDATE`s wait at the pause (locks taken so far stay held). */
const updatesHeldAt = (tx: TestDb, pause: Pause): TestDb =>
  new Proxy(tx, {
    get: (target, property, receiver) =>
      property === 'update'
        ? (table: Parameters<TestDb['update']>[0]) => ({
            set: (values: Parameters<ReturnType<TestDb['update']>['set']>[0]) =>
              holdAt(target.update(table).set(values), pause),
          })
        : Reflect.get(target, property, receiver),
  });

/** A `Db` whose transactions pause before their `UPDATE`s. */
const pausingBeforeUpdate = (db: TestDb, pause: Pause): TestDb =>
  new Proxy(db, {
    get: (target, property, receiver) =>
      property === 'transaction'
        ? (run: (tx: TestDb) => Promise<unknown>) =>
            target.transaction((tx) => run(updatesHeldAt(tx as TestDb, pause)))
        : Reflect.get(target, property, receiver),
  });

describe('lock order: the account row before the session row (no 40P01)', () => {
  it("another admin's reset during B's own change waits instead of deadlocking", async () => {
    await makeSelfSetAdmin('a@example.com');
    const b = await makeSelfSetAdmin('b@example.com');
    await createSession(client.db, { accountId: b, tokenHash: 'b-tab' });
    const pause = makePause();
    // B's change runs up to its UPDATE, holding every lock it took first…
    const own = completeOwnPasswordChange(pausingBeforeUpdate(client.db, pause), {
      accountId: b,
      verifiedPasswordHash: HASH,
      currentSessionTokenHash: 'b-tab',
      passwordHash: 'b-own-new-hash',
      newSessionTokenHash: 'b-fresh',
    });
    await pause.reached;
    // …A's reset of B starts and blocks on one of B's locks…
    const reset = setTemporaryPassword(client.db, {
      accountId: b,
      passwordHash: 'a-chosen-temp',
    });
    await untilALockWaiter();
    // …then B resumes. Had B locked its session before its account, A would
    // now hold the account and wait on the session while B waits on the
    // account: deadlock detected (40P01), and one side a 500.
    pause.release();
    const [ownResult, resetResult] = await Promise.allSettled([own, reset]);
    expect(ownResult).toEqual({ status: 'fulfilled', value: { ok: true } });
    expect(resetResult).toEqual({ status: 'fulfilled', value: { ok: true } });
    // A's reset ran second: it stands, and B's fresh session ended with it.
    const account = await findAccountByEmail(client.db, 'b@example.com');
    expect(account).toMatchObject({
      passwordHash: 'a-chosen-temp',
      passwordSelfSet: false,
    });
    expect(await validateSession(client.db, 'b-fresh')).toBeNull();
  });
});
