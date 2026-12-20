/**
 * Password policy (FR-018d; T009; research R6): at least 12 characters and
 * not on the bundled top-100k common/breached-password list (SecLists'
 * xato-net 10-million-password corpus, checked in as a generated module so
 * seeding and sign-up stay offline and private). Applied wherever a
 * password is chosen: seeding, recovery, adding an admin, setting another
 * admin's password, and the change-password step.
 */

import breachedPasswordList from './generated/breached-passwords.js';

export const MIN_PASSWORD_LENGTH = 12;

export type PasswordRefusalReason = 'too-short' | 'breached';

export type PasswordResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: PasswordRefusalReason;
      readonly message: string;
    };

let breachedSet: Set<string> | undefined;

const getBreachedSet = (): Set<string> => {
  breachedSet ??= new Set(breachedPasswordList.split('\n'));
  return breachedSet;
};

export const isBreachedPassword = (password: string): boolean =>
  getBreachedSet().has(password);

export const checkPassword = (password: string): PasswordResult => {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      reason: 'too-short',
      message: `Passwords must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
    };
  }
  if (isBreachedPassword(password)) {
    return {
      ok: false,
      reason: 'breached',
      message:
        'That password is on a list of commonly used passwords — choose something less guessable.',
    };
  }
  return { ok: true };
};
