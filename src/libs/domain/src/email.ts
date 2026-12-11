/**
 * Email validation + normalization (FR-017b; T008). Emails are normalized
 * to lower case before storage and comparison (data-model.md conventions),
 * for the contact email, admin accounts, and the throttle's per-email key.
 */

export type EmailResult =
  | { readonly ok: true; readonly email: string }
  | { readonly ok: false; readonly message: string };

// Pragmatic shape check: one @, a non-empty local part without spaces, and
// a dotted domain. Deliverability is the mail system's problem; this guards
// against obvious typos (FR-017b).
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Lower-cased, trimmed form used for storage and comparison. */
export const normalizeEmail = (value: string): string => value.trim().toLowerCase();

export const validateEmail = (value: string): EmailResult => {
  const email = normalizeEmail(value);
  if (email === '' || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return {
      ok: false,
      message: 'Enter a valid email address, like name@example.com.',
    };
  }
  return { ok: true, email };
};

// Characters that would change what a `mailto:` link built from the address
// does: `?`/`&` start or chain parameters (a pre-filled subject or body), `,`
// and `;` add recipients, and `#` cuts the address short.
const MAILTO_SPECIAL = /[?&,;#]/;

/**
 * The site's public contact email (FR-017b): a valid, normalized address
 * that the footer can put into a `mailto:` link as-is — refused when it
 * carries anything a mail client would read as parameters or recipients,
 * matching the bio links' parameterless-`mailto:` rule (FR-017a).
 */
export const validateContactEmail = (value: string): EmailResult => {
  if (MAILTO_SPECIAL.test(value)) {
    return {
      ok: false,
      message:
        'Enter just one email address, like name@example.com, with nothing after it.',
    };
  }
  return validateEmail(value);
};
