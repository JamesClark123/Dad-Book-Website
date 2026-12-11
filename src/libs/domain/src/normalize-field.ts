/**
 * The per-kind field normalizers behind per-field change detection
 * (FR-013b; research R15), without the hashing: no Node-only imports, so
 * browser code (the admin forms' unsaved-changes tracking) compares values
 * by exactly the rules the server hashes and stores them by. Exposed as
 * `@tms/domain/normalize-field`; `changed-fields` re-exports it.
 */

import { normalizeBio } from './rich-text/validate.js';
import type { BioKind } from './rich-text/schema.js';

export type FieldKind =
  | { readonly kind: 'text' }
  /** Text stored lower-cased (data-model.md: emails are normalized). */
  | { readonly kind: 'email' }
  | { readonly kind: 'photo-id' }
  | { readonly kind: 'list'; readonly keys: readonly string[] }
  | { readonly kind: 'rich-text'; readonly bio: BioKind };

export type NormalizedField = unknown;

/** Browsers serialize a native form post's textarea newlines as CRLF (HTML
 * form-encoding rules), while the JS path and the DOM use LF: both hashing
 * sides and storage agree on LF, so an untouched multi-line field posted
 * natively still hashes as unchanged. */
const normalizeLineBreaks = (text: string): string => text.replace(/\r\n?/g, '\n');

const normalizeText = (value: unknown): string | null => {
  if (value === null || value === undefined) {
    return null;
  }
  const trimmed = normalizeLineBreaks(String(value)).trim();
  return trimmed === '' ? null : trimmed;
};

const normalizeListRow = (
  keys: readonly string[],
  row: Record<string, unknown>,
): Record<string, string | null> => {
  const normalized: Record<string, string | null> = {};
  for (const key of keys) {
    normalized[key] = normalizeText(row[key]);
  }
  return normalized;
};

const normalizeList = (
  keys: readonly string[],
  value: unknown,
): readonly Record<string, string | null>[] => {
  if (value === null || value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error('List fields must be arrays of rows.');
  }
  return value
    .map((row) => normalizeListRow(keys, (row ?? {}) as Record<string, unknown>))
    .filter((row) => keys.some((key) => row[key] !== null));
};

/**
 * One normalizer per field kind, applied to both the loaded DB value and the
 * parsed submission before hashing (and, for rich text, before storage) so
 * an untouched field always hashes the same as what was loaded.
 *
 * Rich text must already be structurally valid: actions validate with
 * `parseBio` (and surface its message as a field error) before diffing, so a
 * normalization failure here is a programming error and throws.
 */
export const normalizeField = (kind: FieldKind, value: unknown): NormalizedField => {
  switch (kind.kind) {
    case 'text':
    case 'photo-id':
      return normalizeText(value);
    case 'email':
      return normalizeText(value)?.toLowerCase() ?? null;
    case 'list':
      return normalizeList(kind.keys, value);
    case 'rich-text': {
      if (value === null || value === undefined) {
        return null;
      }
      const normalized = normalizeBio(kind.bio, value);
      if (!normalized.ok) {
        throw new Error(
          `normalizeField: invalid ${kind.bio} document (validate before diffing): ${normalized.message}`,
        );
      }
      return normalized.json;
    }
  }
};
