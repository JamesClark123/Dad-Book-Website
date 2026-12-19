/**
 * The change-password decision (T045; FR-018c/d; contracts/http.md): the
 * current password is ALWAYS required — for a forced change that is the
 * temporary password itself, whose 72 h window applies here too (expired
 * mid-flow shows the same expired message, and another admin or the recover
 * CLI is then the path; seeded passwords don't expire). On success the
 * account becomes self-set, every session dies, and the submitter gets a
 * fresh session in the same transaction (rotation) — but only if the
 * submitting session still exists and the hash just verified is still the
 * stored one; otherwise (e.g. another admin reset this account meanwhile)
 * the outcome is `session-ended` and nothing changes.
 */

import { verify } from '@node-rs/argon2';
import { checkPassword } from '@tms/domain';
import {
  claimEmailSlot,
  completeOwnPasswordChange,
  type Db,
  findAccountByEmail,
  isTempPasswordExpired,
  recordEmailFailure,
  recordEmailSuccess,
} from '@tms/main-postgres';
import { hashPassword } from './password-hashing.js';
import { generateSessionToken, hashSessionToken } from './session.js';
import { EXPIRED_TEMP_PASSWORD_MESSAGE } from './sign-in.js';

export const CURRENT_PASSWORD_REFUSED_MESSAGE = 'Your current password was not accepted.';

// The session already identifies the account, so saying the check was
// skipped reveals nothing — and keeps a correct password typed inside the
// delay from reading as "wrong". It doesn't claim wrong attempts: the delay
// also follows a correct one (claim-then-verify), e.g. a double submit.
export const CURRENT_PASSWORD_THROTTLED_MESSAGE =
  'Your current password wasn’t checked because of too many attempts in a short time. Wait a moment and try again.';

export type ChangePasswordOutcome =
  | { readonly kind: 'success'; readonly token: string }
  | { readonly kind: 'session-ended' }
  | {
      readonly kind: 'refused';
      readonly field: 'currentPassword' | 'newPassword';
      readonly message: string;
    };

export interface ChangePasswordSession {
  readonly accountId: string;
  readonly email: string;
  /** The submitting session's token hash (the compare-and-swap's anchor). */
  readonly sessionTokenHash: string;
}

const currentPasswordRefused = (message: string): ChangePasswordOutcome => ({
  kind: 'refused',
  field: 'currentPassword',
  message,
});

export const changePassword = async (
  db: Db,
  session: ChangePasswordSession,
  input: { readonly currentPassword: string; readonly newPassword: string },
): Promise<ChangePasswordOutcome> => {
  // The same claim-then-verify delay as sign-in (FR-021): without it, a
  // session holder has an unlimited Argon2 oracle on the current password.
  const claim = await claimEmailSlot(db, session.email);
  if (!claim.allowed) {
    return currentPasswordRefused(CURRENT_PASSWORD_THROTTLED_MESSAGE);
  }
  const account = await findAccountByEmail(db, session.email);
  if (account === null || !(await verify(account.passwordHash, input.currentPassword))) {
    await recordEmailFailure(db, session.email);
    return currentPasswordRefused(CURRENT_PASSWORD_REFUSED_MESSAGE);
  }
  // The 72 h window applies wherever the temporary password is verified;
  // the expired case counts as neither failure nor success (sign-in's rule).
  if (isTempPasswordExpired(account)) {
    return currentPasswordRefused(EXPIRED_TEMP_PASSWORD_MESSAGE);
  }
  // A successful verification clears the delay row, like sign-in's.
  await recordEmailSuccess(db, session.email);
  const policy = checkPassword(input.newPassword);
  if (!policy.ok) {
    return { kind: 'refused', field: 'newPassword', message: policy.message };
  }
  const token = generateSessionToken();
  const result = await completeOwnPasswordChange(db, {
    accountId: account.id,
    verifiedPasswordHash: account.passwordHash,
    currentSessionTokenHash: session.sessionTokenHash,
    passwordHash: await hashPassword(input.newPassword),
    newSessionTokenHash: hashSessionToken(token),
  });
  return result.ok ? { kind: 'success', token } : { kind: 'session-ended' };
};
