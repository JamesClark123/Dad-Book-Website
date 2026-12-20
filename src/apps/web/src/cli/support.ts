/**
 * Shared plumbing for the one-shot CLIs (contracts/ops-cli.md). The seed and
 * recover variables are deliberately NOT in `src/env.ts` (FR-018a: the
 * server never reads them; leftover values are inert), so the CLIs own
 * these environment reads — the package's recorded Rule VIII deviation.
 * Exit codes: 0 success · 1 precondition/validation refused · 2 required
 * configuration missing. Messages never print passwords.
 */

import { checkPassword, normalizeEmail, validateEmail } from '@tms/domain';
import { createClient, type DbClient } from '@tms/main-postgres';
import { hashPassword } from '../server/password-hashing.js';

export const EXIT_REFUSED = 1;
export const EXIT_MISSING_CONFIG = 2;

export interface CliIo {
  readonly log: (message: string) => void;
  readonly error: (message: string) => void;
  readonly exit: (code: number) => never;
}

export const defaultIo: CliIo = {
  log: (message) => console.log(message),
  error: (message) => console.error(message),
  exit: (code) => process.exit(code),
};

/** A required variable; absent or empty → exit 2 with its name. */
export const requireVariable = (name: string, io: CliIo): string => {
  // Deliberate direct read: these variables are excluded from env.ts (above).
  const value = process.env[name];
  if (value === undefined || value === '') {
    io.error(`${name} is required and was not set`);
    io.exit(EXIT_MISSING_CONFIG);
  }
  return value;
};

/** Validates per FR-018d/FR-017b; exits 1 on refusal. Returns the
 * normalized email and the Argon2id hash. */
export const validateCredentials = async (
  rawEmail: string,
  rawPassword: string,
  io: CliIo,
): Promise<{ email: string; passwordHash: string }> => {
  const email = validateEmail(rawEmail);
  if (!email.ok) {
    io.error(`the email address is not valid: ${email.message}`);
    io.exit(EXIT_REFUSED);
  }
  const password = checkPassword(rawPassword);
  if (!password.ok) {
    io.error(`the password does not meet the policy (FR-018d): ${password.message}`);
    io.exit(EXIT_REFUSED);
  }
  return {
    email: normalizeEmail(rawEmail),
    passwordHash: await hashPassword(rawPassword),
  };
};

export const connect = (io: CliIo): DbClient => {
  const url = requireVariable('DATABASE_URL', io);
  return createClient(url, { max: 1 });
};
