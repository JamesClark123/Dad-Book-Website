/**
 * Per-field change detection for admin saves (FR-013b; T012a; research R15).
 *
 * Every edit form carries an `orig_<field>` hidden input: the SHA-256 of the
 * canonical JSON of the value the form loaded. The action normalizes the
 * parsed submission with the same per-kind normalizer the loader used on
 * the DB value (`normalizeField`), hashes it, and writes only the fields
 * whose hash differs (`changedFields`) — so last-save-wins holds per field
 * without JavaScript and from stale tabs. The changed set carries each
 * field's normalized value and its hash, which the action returns as
 * `savedHashes` for the form snapshot to adopt.
 */

import { createHash } from 'node:crypto';
import {
  type FieldKind,
  type NormalizedField,
  normalizeField,
} from './normalize-field.js';

export { normalizeField } from './normalize-field.js';
export type { FieldKind, NormalizedField } from './normalize-field.js';

const sortDeep = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(sortDeep);
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortDeep(record[key]);
    }
    return sorted;
  }
  return value;
};

/** Canonical JSON: recursively key-sorted, so hashes ignore key order. */
export const canonicalJson = (value: NormalizedField): string =>
  JSON.stringify(sortDeep(value)) ?? 'null';

export const hashNormalized = (value: NormalizedField): string =>
  createHash('sha256').update(canonicalJson(value)).digest('hex');

export const normalizeAndHash = (
  kind: FieldKind,
  value: unknown,
): { readonly value: NormalizedField; readonly hash: string } => {
  const normalized = normalizeField(kind, value);
  return { value: normalized, hash: hashNormalized(normalized) };
};

export interface SubmittedField {
  readonly kind: FieldKind;
  readonly value: unknown;
}

export interface ChangedField {
  readonly value: NormalizedField;
  readonly hash: string;
}

/**
 * The fields whose submitted value differs from the `orig_<field>` hash the
 * form loaded. A field submitted without its `orig_<field>` counts as
 * changed (a form the server rendered always carries them; their absence
 * means there is nothing to prove the admin saw the current value, and
 * writing is the only behavior that cannot silently drop an edit).
 */
export const changedFields = (
  submitted: Readonly<Record<string, SubmittedField>>,
  originalHashes: Readonly<Record<string, string>>,
): Record<string, ChangedField> => {
  const changed: Record<string, ChangedField> = {};
  for (const [field, { kind, value }] of Object.entries(submitted)) {
    const normalized = normalizeAndHash(kind, value);
    if (originalHashes[field] !== normalized.hash) {
      changed[field] = normalized;
    }
  }
  return changed;
};
