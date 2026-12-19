/**
 * Deployment-level one-shots (contracts/ops-cli.md): `seedStore` creates the
 * first admin of a genuinely empty store plus the singleton content rows
 * (the seeded password has NO `temp_password_set_at` — it doesn't expire,
 * research R13); `recoverAccount` sets a temporary password on a named,
 * EXISTING account and ends its sessions. Both are single transactions with
 * their preconditions inside; the CLIs own the environment reads and exit
 * codes (FR-018a/b).
 */

import { eq, sql as rawSql } from 'drizzle-orm';
import type { Db } from './client.js';
import {
  adminAccount,
  authorProfile,
  book,
  session,
  siteSettings,
} from './schema/index.js';

export type SeedResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: 'not-empty' | 'missing-account';
      readonly message: string;
    };

const EMPTY_BIO = { type: 'doc', content: [{ type: 'paragraph' }] };

/** True when the store holds no admin accounts AND no content rows. */
const storeIsEmpty = async (tx: Db): Promise<boolean> => {
  const rows = (await tx.execute(
    rawSql`SELECT
        (SELECT count(*) FROM admin_account) +
        (SELECT count(*) FROM book) +
        (SELECT count(*) FROM author_profile) +
        (SELECT count(*) FROM site_settings) AS total`,
  )) as unknown as { total: string | number }[];
  return Number(rows[0]?.total ?? 1) === 0;
};

export const seedStore = async (
  db: Db,
  input: { readonly email: string; readonly passwordHash: string },
): Promise<SeedResult> =>
  db.transaction(async (tx) => {
    if (!(await storeIsEmpty(tx))) {
      return {
        ok: false,
        reason: 'not-empty',
        message:
          'The store already holds data; seeding is only for a new, empty store (FR-018a).',
      } as const;
    }
    await tx.insert(adminAccount).values({
      email: input.email,
      passwordHash: input.passwordHash,
      passwordSelfSet: false,
      mustChangePassword: true,
      tempPasswordSetAt: null, // the seeded password doesn't expire
    });
    await tx.insert(book).values({ id: 1 });
    await tx
      .insert(authorProfile)
      .values({ id: 1, shortBio: EMPTY_BIO, fullBio: EMPTY_BIO });
    await tx.insert(siteSettings).values({ id: 1, launched: false });
    return { ok: true } as const;
  });

export const recoverAccount = async (
  db: Db,
  input: { readonly email: string; readonly passwordHash: string },
): Promise<SeedResult> =>
  db.transaction(async (tx) => {
    const updated = await tx
      .update(adminAccount)
      .set({
        passwordHash: input.passwordHash,
        passwordSelfSet: false,
        mustChangePassword: true,
        tempPasswordSetAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(adminAccount.email, input.email))
      .returning({ id: adminAccount.id });
    const account = updated[0];
    if (account === undefined) {
      return {
        ok: false,
        reason: 'missing-account',
        message:
          'Recovery only resets an existing account; it never creates one (FR-018b).',
      } as const;
    }
    await tx.delete(session).where(eq(session.adminAccountId, account.id));
    return { ok: true } as const;
  });
