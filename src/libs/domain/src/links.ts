/**
 * Link validation (FR-017a; T007).
 *
 * Two surfaces:
 * - `validateAbsoluteHttpsUrl` — retailer links, social links, and the
 *   newsletter URL: absolute `https://` only.
 * - `validateBioLink` — link marks inside the bios: absolute `https://`, a
 *   single-address parameterless `mailto:`, or one of the site's own paths
 *   (`/`, `/about`, `/#buy`). Protocol-relative (`//…`) and `/\…` forms are
 *   refused, and `http://` is refused with the `https://` suggestion.
 */

import { validateEmail } from './email.js';

export type LinkRefusalReason =
  | 'empty'
  | 'http'
  | 'not-https'
  | 'invalid-url'
  | 'mailto-invalid'
  | 'unknown-path';

export type LinkResult =
  | { readonly ok: true; readonly url: string }
  | {
      readonly ok: false;
      readonly reason: LinkRefusalReason;
      readonly message: string;
    };

export const SAME_SITE_BIO_PATHS = ['/', '/about', '/#buy'] as const;

const HTTP_SUGGESTION = 'http:// links are not allowed — use https:// instead.';

const refuse = (reason: LinkRefusalReason, message: string): LinkResult => ({
  ok: false,
  reason,
  message,
});

const parseUrl = (value: string): URL | null => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

/** Absolute `https://` URLs only (retailer, social, newsletter; FR-017a). */
export const validateAbsoluteHttpsUrl = (value: string): LinkResult => {
  const trimmed = value.trim();
  if (trimmed === '') {
    return refuse('empty', 'Enter a link.');
  }
  // `new URL('//x')` would throw rather than reveal the intent, so name the
  // protocol-relative form explicitly for a clearer refusal.
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return refuse('not-https', 'Links must be full https:// addresses.');
  }
  const url = parseUrl(trimmed);
  if (url === null) {
    return refuse(
      'invalid-url',
      'That doesn’t look like a full address. Links must start with https://.',
    );
  }
  if (url.protocol === 'http:') {
    return refuse('http', HTTP_SUGGESTION);
  }
  if (url.protocol !== 'https:' || url.hostname === '') {
    return refuse('not-https', 'Links must be full https:// addresses.');
  }
  return { ok: true, url: trimmed };
};

const validateMailto = (value: string): LinkResult => {
  const rest = value.slice('mailto:'.length);
  if (rest.includes('?')) {
    return refuse(
      'mailto-invalid',
      'Email links can’t carry extra parameters — use just mailto:name@example.com.',
    );
  }
  const addresses = rest.split(',');
  const first = addresses[0];
  if (addresses.length !== 1 || first === undefined || !validateEmail(first).ok) {
    return refuse(
      'mailto-invalid',
      'Email links must point at exactly one valid address, like mailto:name@example.com.',
    );
  }
  return { ok: true, url: value };
};

/**
 * Bio link kinds (FR-017a): `https://` absolute, single-address
 * parameterless `mailto:`, or a same-site path from `SAME_SITE_BIO_PATHS`.
 */
export const validateBioLink = (value: string): LinkResult => {
  const trimmed = value.trim();
  if (trimmed === '') {
    return refuse('empty', 'Enter a link.');
  }
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return refuse('unknown-path', 'Links to this site can only be /, /about, or /#buy.');
  }
  if (trimmed.startsWith('/')) {
    if ((SAME_SITE_BIO_PATHS as readonly string[]).includes(trimmed)) {
      return { ok: true, url: trimmed };
    }
    return refuse('unknown-path', 'Links to this site can only be /, /about, or /#buy.');
  }
  if (trimmed.toLowerCase().startsWith('mailto:')) {
    return validateMailto(trimmed);
  }
  const url = parseUrl(trimmed);
  if (url !== null && url.protocol === 'http:') {
    return refuse('http', HTTP_SUGGESTION);
  }
  return validateAbsoluteHttpsUrl(trimmed);
};
