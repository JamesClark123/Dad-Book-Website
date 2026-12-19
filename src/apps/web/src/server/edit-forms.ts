/**
 * The shared edit-form engine (T046–T049; FR-013b; research R15). Each
 * admin form declares a field-kind table; the loader snapshots the DB row
 * through `normalizeAndHash` (the same per-kind normalizer the action
 * uses), and the action parses the submission (the wire format in
 * `utils/edit-form-encoding.ts`: plain text for text/photo kinds, one input
 * per list cell, JSON for rich text), validates, diffs against the posted
 * `orig_<name>` hashes with `changedFields`, and writes only what changed —
 * returning `savedHashes` for the client snapshot to adopt.
 * - A field whose `field_<name>` is absent was not submitted: it is
 *   skipped, never cleared. Only a submitted empty value clears.
 * - Shape problems are field errors, found before any diffing: a bio the
 *   schema refuses (its `parseBio` message), a photo id that isn't a UUID,
 *   an unreadable JSON value.
 */

import {
  type BioKind,
  changedFields,
  type FieldKind,
  normalizeAndHash,
  parseBio,
} from '@tms/domain';
import {
  fieldInputName,
  listRowsFromForm,
  origInputName,
} from '../utils/edit-form-encoding.js';
import { isUuid } from './photo-urls.js';

export interface FieldSpec {
  readonly kind: FieldKind;
  /** A refusal message for a normalized value, or null when fine. */
  readonly validate?: (value: unknown) => string | null;
}

export type FormSpec = Readonly<Record<string, FieldSpec>>;

export interface FormSnapshot {
  readonly values: Record<string, unknown>;
  readonly origHashes: Record<string, string>;
}

/** The loader side: normalized values + hashes from the DB row. */
export const snapshotFromRecord = (
  spec: FormSpec,
  row: Record<string, unknown>,
): FormSnapshot => {
  const values: Record<string, unknown> = {};
  const origHashes: Record<string, string> = {};
  for (const [name, field] of Object.entries(spec)) {
    const normalized = normalizeAndHash(field.kind, row[name]);
    values[name] = normalized.value;
    origHashes[name] = normalized.hash;
  }
  return { values, origHashes };
};

export interface ParsedSubmission {
  /** camelCase column → normalized changed value (saveContentFields input). */
  readonly fields: Record<string, unknown>;
  /** Field → hash of what was written (the form snapshot adopts these). */
  readonly savedHashes: Record<string, string>;
  /** Field-level refusals; non-empty means nothing may be saved (FR-017). */
  readonly errors: Record<string, string>;
  /** The readable submitted fields as posted, with their `orig_` hashes, so
   * a refused native (no-JS) submission re-renders what the admin typed. */
  readonly submitted: FormSnapshot;
}

export const UNREADABLE_FIELD_MESSAGE = 'This field was submitted in an unreadable form.';

export const PHOTO_UNAVAILABLE_MESSAGE =
  'That photo is no longer available — choose another.';

type ReadResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly message: string };

const refused = (message: string): ReadResult => ({ ok: false, message });

const parseJson = (raw: string): ReadResult => {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return refused(UNREADABLE_FIELD_MESSAGE);
  }
};

/** Lists arrive as cell inputs under an empty marker; a JSON array is
 * accepted too, any other JSON is unreadable. */
const readList = (form: FormData, name: string, raw: string): ReadResult => {
  if (raw.trim() === '') {
    return { ok: true, value: listRowsFromForm(form, name) };
  }
  const parsed = parseJson(raw);
  return parsed.ok && !Array.isArray(parsed.value)
    ? refused(UNREADABLE_FIELD_MESSAGE)
    : parsed;
};

const readRichText = (bio: BioKind, raw: string): ReadResult => {
  if (raw.trim() === '') {
    return { ok: true, value: null };
  }
  const parsed = parseJson(raw);
  if (!parsed.ok) {
    return parsed;
  }
  const document = parseBio(bio, parsed.value);
  return document.ok ? parsed : refused(document.message);
};

// Photo ids feed `::uuid` casts; a malformed one is a field error, not a 500.
const readPhotoId = (raw: string): ReadResult => {
  const trimmed = raw.trim();
  return trimmed === '' || isUuid(trimmed)
    ? { ok: true, value: raw }
    : refused(PHOTO_UNAVAILABLE_MESSAGE);
};

const readField = (
  form: FormData,
  name: string,
  kind: FieldKind,
  raw: string,
): ReadResult => {
  switch (kind.kind) {
    case 'list':
      return readList(form, name, raw);
    case 'rich-text':
      return readRichText(kind.bio, raw);
    case 'photo-id':
      return readPhotoId(raw);
    default:
      return { ok: true, value: raw };
  }
};

/** A value and its posted `orig_` hash travel together (research R15). */
const recordSubmitted = (
  submitted: FormSnapshot,
  name: string,
  value: unknown,
  orig: FormDataEntryValue | null,
): void => {
  submitted.values[name] = value;
  if (typeof orig === 'string') {
    submitted.origHashes[name] = orig;
  }
};

const refusal = (
  errors: Record<string, string>,
  submitted: FormSnapshot,
): ParsedSubmission => ({ fields: {}, savedHashes: {}, errors, submitted });

/** The action side: parse → validate → diff. */
export const parseSubmission = (spec: FormSpec, form: FormData): ParsedSubmission => {
  const errors: Record<string, string> = {};
  const fieldsIn: Record<string, { kind: FieldKind; value: unknown }> = {};
  const submitted: FormSnapshot = { values: {}, origHashes: {} };
  for (const [name, field] of Object.entries(spec)) {
    const raw = form.get(fieldInputName(name));
    if (typeof raw !== 'string') {
      continue; // not submitted: skipped, never cleared
    }
    const read = readField(form, name, field.kind, raw);
    if (!read.ok) {
      // Not echoed: the form keeps the value it loaded for this field.
      errors[name] = read.message;
      continue;
    }
    recordSubmitted(submitted, name, read.value, form.get(origInputName(name)));
    fieldsIn[name] = { kind: field.kind, value: read.value };
  }
  if (Object.keys(errors).length > 0) {
    return refusal(errors, submitted);
  }
  const changed = changedFields(fieldsIn, submitted.origHashes);
  const fields: Record<string, unknown> = {};
  const savedHashes: Record<string, string> = {};
  for (const [name, change] of Object.entries(changed)) {
    const message = spec[name]?.validate?.(change.value) ?? null;
    if (message !== null) {
      errors[name] = message;
      continue;
    }
    fields[name] = change.value;
    savedHashes[name] = change.hash;
  }
  // Validation failures save nothing at all (FR-017, FR-013a).
  if (Object.keys(errors).length > 0) {
    return refusal(errors, submitted);
  }
  return { fields, savedHashes, errors, submitted };
};
