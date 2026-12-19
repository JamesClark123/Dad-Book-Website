/**
 * The admin forms' specs: the field-kind tables (utils/edit-form-kinds.ts,
 * shared with the browser) plus validators (T047–T049). Each spec
 * feeds `snapshotFromRecord` in the loader and `parseSubmission` in the
 * action, so both sides normalize identically (FR-013b). Validators return
 * field-level messages (FR-017); photo references, clear-protection and the
 * launch gate are enforced inside `saveContentFields`' transaction.
 */

import { validateAbsoluteHttpsUrl, validateContactEmail } from '@tms/domain';
import {
  AUTHOR_FIELD_KINDS,
  BOOK_FIELD_KINDS,
  type FieldKinds,
  SITE_FIELD_KINDS,
} from '../utils/edit-form-kinds.js';
import { SOCIAL_PLATFORMS } from '../utils/social-platforms.js';
import type { FormSpec } from './edit-forms.js';
import { isUuid } from './photo-urls.js';

type Row = Record<string, string | null>;

// `normalizeField('list')` always hands validators an array of rows.
const asRows = (value: unknown): readonly Row[] => (value as readonly Row[] | null) ?? [];

const validateRetailerLinks = (value: unknown): string | null => {
  const rows = asRows(value);
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.name === null) {
      return 'Every retailer link needs a name.';
    }
    const url = row.url ?? '';
    const link = validateAbsoluteHttpsUrl(url);
    if (!link.ok) {
      return `“${row.name}”: ${link.message}`;
    }
    if (seen.has(url)) {
      return 'Two retailer links point at the same address — remove one.';
    }
    seen.add(url);
  }
  return null;
};

const validateSocialLinks = (value: unknown): string | null => {
  const rows = asRows(value);
  const seen = new Set<string>();
  for (const row of rows) {
    const platform = row.platform ?? '';
    if (!(SOCIAL_PLATFORMS as readonly string[]).includes(platform)) {
      return 'Choose a platform for every social link.';
    }
    if (seen.has(platform)) {
      return 'At most one link per platform.';
    }
    seen.add(platform);
    const link = validateAbsoluteHttpsUrl(row.url ?? '');
    if (!link.ok) {
      return `${platform}: ${link.message}`;
    }
  }
  return null;
};

const validateAboutPhotos = (value: unknown): string | null => {
  const seen = new Set<string>();
  for (const row of asRows(value)) {
    if (row.photoId === null) {
      return 'Every About photo row needs a photo.';
    }
    // Photo ids feed `::uuid` casts in the save; a malformed one is refused here.
    if (!isUuid(row.photoId)) {
      return 'One of the About photos is no longer available — choose it again.';
    }
    // UUIDs compare case-insensitively (as Postgres does), so `A…` and `a…`
    // are the same photo.
    const canonicalId = row.photoId.toLowerCase();
    if (seen.has(canonicalId)) {
      return 'The same photo is in the list twice — remove one.';
    }
    seen.add(canonicalId);
  }
  return null;
};

// The value is already trimmed and lower-cased by the `email` field kind.
const optionalContactEmail = (value: unknown): string | null => {
  if (value === null) {
    return null;
  }
  const result = validateContactEmail(String(value));
  return result.ok ? null : result.message;
};

const optionalHttpsUrl = (value: unknown): string | null => {
  if (value === null) {
    return null;
  }
  const result = validateAbsoluteHttpsUrl(String(value));
  return result.ok ? null : result.message;
};

type Validator = (value: unknown) => string | null;

/** A form's spec: its field kinds (shared with the browser) + validators. */
const specFrom = (
  kinds: FieldKinds,
  validators: Readonly<Record<string, Validator>> = {},
): FormSpec =>
  Object.fromEntries(
    Object.entries(kinds).map(([name, kind]) => {
      const validate = validators[name];
      return [name, validate === undefined ? { kind } : { kind, validate }];
    }),
  );

export const BOOK_FORM: FormSpec = specFrom(BOOK_FIELD_KINDS, {
  retailerLinks: validateRetailerLinks,
});

export const AUTHOR_FORM: FormSpec = specFrom(AUTHOR_FIELD_KINDS, {
  aboutPhotos: validateAboutPhotos,
});

export const SITE_FORM: FormSpec = specFrom(SITE_FIELD_KINDS, {
  contactEmail: optionalContactEmail,
  socialLinks: validateSocialLinks,
  newsletterUrl: optionalHttpsUrl,
});
