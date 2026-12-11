/**
 * The one set of Argon2id parameters (FR-020 timing; research R5). Every
 * hash the app writes — sign-in's dummy, admin-set and self-set passwords,
 * the seed/recover CLIs — goes through `hashPassword`, so an unknown-email
 * verification costs exactly what a real one does. Pinned explicitly rather
 * than left to the library's defaults, which a version bump could change.
 * (The algorithm is the library default, Argon2id; `password-hashing.test`
 * asserts the encoded `$argon2id$v=19$m=19456,t=2,p=1$` prefix.)
 */

import { hash, type Options } from '@node-rs/argon2';

export const ARGON2_OPTIONS = {
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const satisfies Options;

export const hashPassword = (password: string): Promise<string> =>
  hash(password, ARGON2_OPTIONS);
