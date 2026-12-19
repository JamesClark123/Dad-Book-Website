/**
 * The sign-in decision (T045; FR-020, FR-021; contracts/http.md sign-in).
 * Order: source count (one atomic increment-and-check, so a concurrent
 * burst is capped as it arrives) → a free verify slot (verify-slots.ts) →
 * email delay (slot claimed atomically BEFORE Argon2) → verify. Every
 * attempt counts against its source up front; a success, and the expired-
 * temporary-password outcome, give it back. Unknown emails get a dummy
 * Argon2 verification so timing is existence-blind, refusal messages never
 * reveal whether an account exists, and the expired-temporary-password
 * message appears ONLY after the submitted password verified — counted as
 * neither a throttle failure nor a success.
 */

import { randomBytes } from 'node:crypto';
import { verify } from '@node-rs/argon2';
import { sourceBuckets, validateEmail } from '@tms/domain';
import {
  type AdminAccountRow,
  claimEmailSlot,
  claimSourceAttempt,
  createSession,
  type Db,
  findAccountByEmail,
  isTempPasswordExpired,
  recordEmailFailure,
  recordEmailSuccess,
  refundSourceAttempt,
} from '@tms/main-postgres';
import { hashPassword } from './password-hashing.js';
import { generateSessionToken, hashSessionToken } from './session.js';
import { deriveSource } from './source.js';
import { releaseVerifySlot, tryAcquireVerifySlot } from './verify-slots.js';

// One generic message for every ordinary refusal (FR-020): wrong password,
// unknown email, the per-email delay, and a busy server all read the same.
export const SIGN_IN_REFUSED_MESSAGE =
  'That email and password were not accepted. Check both and try again in a moment.';

export const SOURCE_BLOCKED_MESSAGE =
  'Too many sign-in attempts from your network. Try again later.';

export const EXPIRED_TEMP_PASSWORD_MESSAGE =
  'This temporary password has expired. Ask another admin to set a new one, or ask the site operator to run recovery.';

/**
 * A real Argon2id hash of an unguessable value, made at startup with the
 * same `ARGON2_OPTIONS` as every real hash: unknown emails verify against
 * it, so their timing matches a wrong password on a real account.
 */
export const DUMMY_HASH: Promise<string> = hashPassword(
  randomBytes(32).toString('base64url'),
);

export type SignInOutcome =
  | {
      readonly kind: 'success';
      readonly token: string;
      readonly mustChangePassword: boolean;
    }
  | { readonly kind: 'refused'; readonly message: string };

export interface SignInRequestContext {
  readonly db: Db;
  readonly remoteAddress: string;
  readonly forwardedFor: readonly string[];
  readonly trustProxy: number;
}

const REFUSED: SignInOutcome = { kind: 'refused', message: SIGN_IN_REFUSED_MESSAGE };

const requestBuckets = (context: SignInRequestContext): readonly string[] => {
  const source = deriveSource({
    socketAddress: context.remoteAddress,
    forwardedFor: context.forwardedFor,
    trustProxy: context.trustProxy,
  });
  return source === null ? [] : sourceBuckets(source);
};

const startSession = async (db: Db, account: AdminAccountRow): Promise<SignInOutcome> => {
  const token = generateSessionToken();
  await createSession(db, { accountId: account.id, tokenHash: hashSessionToken(token) });
  return { kind: 'success', token, mustChangePassword: account.mustChangePassword };
};

/** Steps 3–5, run while holding a verify slot. */
const verifyAndConclude = async (
  db: Db,
  buckets: readonly string[],
  email: string,
  password: string,
): Promise<SignInOutcome> => {
  // 3. Per-email delay: the slot is claimed before any password check, and
  //    a refusal is immediate, password unchecked (FR-021).
  const claim = await claimEmailSlot(db, email);
  if (!claim.allowed) {
    return REFUSED;
  }
  // 4. Verify — dummy verification for unknown emails (FR-020).
  const account = await findAccountByEmail(db, email);
  const passwordOk = await verify(account?.passwordHash ?? (await DUMMY_HASH), password);
  if (account === null || !passwordOk) {
    await recordEmailFailure(db, email);
    return REFUSED;
  }
  // 5. The password verified: this attempt doesn't count against the
  //    source. An expired temporary password (FR-018d) tells nothing to
  //    anyone who doesn't already hold it; its email row is left as is.
  await refundSourceAttempt(db, buckets);
  if (isTempPasswordExpired(account)) {
    return { kind: 'refused', message: EXPIRED_TEMP_PASSWORD_MESSAGE };
  }
  await recordEmailSuccess(db, email);
  return startSession(db, account);
};

export const signIn = async (
  context: SignInRequestContext,
  input: { readonly email: string; readonly password: string },
): Promise<SignInOutcome> => {
  // A malformed "email" never touches the store: without this, every
  // distinct junk string would insert an email_throttle row.
  const emailCheck = validateEmail(input.email);
  if (!emailCheck.ok) {
    return REFUSED;
  }
  const buckets = requestBuckets(context);
  // 1. Source (FR-021): counted first, atomically; refused attempts count.
  const source = await claimSourceAttempt(context.db, buckets);
  if (source.blocked) {
    return { kind: 'refused', message: SOURCE_BLOCKED_MESSAGE };
  }
  // 2. Capacity: never queue an Argon2 verification behind a burst.
  if (!tryAcquireVerifySlot()) {
    return REFUSED;
  }
  try {
    return await verifyAndConclude(context.db, buckets, emailCheck.email, input.password);
  } finally {
    releaseVerifySlot();
  }
};
