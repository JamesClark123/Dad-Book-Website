/**
 * The `/admin/accounts` action (T057; US5; FR-018b–d, FR-019): add an
 * admin, set ANOTHER admin's temporary password, remove an admin. The
 * last-admin invariant and same-transaction session endings live in
 * `@tms/main-postgres`'s locking account functions. Refused here before
 * the store is touched: a malformed account id (it would raise Postgres
 * 22P02 mid-transaction — a 500), and a temporary password for your own
 * account (it would sign you out and mark your password temporary; the
 * change-password page is the way to change your own).
 */

import { checkPassword, validateEmail } from '@tms/domain';
import {
  createAdmin,
  type Db,
  removeAdmin,
  setTemporaryPassword,
} from '@tms/main-postgres';
import { hashPassword } from './password-hashing.js';
import { isUuid } from './photo-urls.js';

export interface AccountOutcome {
  readonly ok: boolean;
  readonly message: string;
}

export const NO_SUCH_ADMIN_MESSAGE = 'That admin no longer exists.';

export const SELF_TEMPORARY_PASSWORD_MESSAGE =
  'To change your own password, use Change password — a temporary password would sign you out and expire in 72 hours.';

const addAdmin = async (
  db: Db,
  email: string,
  password: string,
): Promise<AccountOutcome> => {
  const emailCheck = validateEmail(email);
  if (!emailCheck.ok) {
    return { ok: false, message: emailCheck.message };
  }
  const policy = checkPassword(password);
  if (!policy.ok) {
    return { ok: false, message: policy.message };
  }
  const result = await createAdmin(db, {
    email: emailCheck.email,
    passwordHash: await hashPassword(password),
  });
  return result.ok
    ? {
        ok: true,
        message: `${emailCheck.email} was added. They must sign in and choose their own password within 72 hours.`,
      }
    : { ok: false, message: result.message };
};

const setPassword = async (
  db: Db,
  selfId: string,
  accountId: string,
  password: string,
): Promise<AccountOutcome> => {
  if (accountId === selfId) {
    return { ok: false, message: SELF_TEMPORARY_PASSWORD_MESSAGE };
  }
  const policy = checkPassword(password);
  if (!policy.ok) {
    return { ok: false, message: policy.message };
  }
  const result = await setTemporaryPassword(db, {
    accountId,
    passwordHash: await hashPassword(password),
  });
  return result.ok
    ? {
        ok: true,
        message:
          'Temporary password set. Their sessions have ended; it must be replaced within 72 hours.',
      }
    : { ok: false, message: result.message };
};

const remove = async (db: Db, accountId: string): Promise<AccountOutcome> => {
  const result = await removeAdmin(db, accountId);
  return result.ok
    ? { ok: true, message: 'Admin removed; their sessions have ended.' }
    : { ok: false, message: result.message };
};

/**
 * The form's `accountId` in Postgres's canonical (lower-case) text form, or
 * null when it isn't a UUID. `isUuid` and Postgres both accept any case, so
 * without this an upper-cased copy of your own id would slip past the
 * `=== selfId` refusal while still naming your row in the database.
 */
const readAccountId = (form: FormData): string | null => {
  const raw = String(form.get('accountId') ?? '');
  return isUuid(raw) ? raw.toLowerCase() : null;
};

/** Runs the form's `intent` as the admin `selfId` (a canonical id from the
 * session row). */
export const runAccountAction = async (
  db: Db,
  selfId: string,
  form: FormData,
): Promise<AccountOutcome> => {
  const intent = String(form.get('intent') ?? '');
  const password = String(form.get('password') ?? '');
  if (intent === 'add') {
    return addAdmin(db, String(form.get('email') ?? ''), password);
  }
  if (intent !== 'set-password' && intent !== 'remove') {
    return { ok: false, message: 'Unknown account action.' };
  }
  const accountId = readAccountId(form);
  if (accountId === null) {
    return { ok: false, message: NO_SUCH_ADMIN_MESSAGE };
  }
  return intent === 'remove'
    ? remove(db, accountId)
    : setPassword(db, selfId, accountId, password);
};
