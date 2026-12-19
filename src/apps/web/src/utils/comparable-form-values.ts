/**
 * Edit-form values in the shape the server would store them, for deciding
 * whether a form holds unsaved edits. The editors report raw values (an
 * emptied text field as `''`, TipTap's `getJSON()` with its own link attrs,
 * an emptied bio as an empty paragraph), while the loaded values are
 * server-normalized; comparing both through the server's per-kind
 * normalizer (`normalizeField`) means a reverted edit is not an edit.
 * - A bio with no text compares as `null` (what an unset bio loads as).
 * - A bio the schema refuses compares as-is: it differs from anything saved,
 *   so the form stays dirty until it is fixed or reverted.
 * - A field with no kind compares as-is.
 */

import { isEmptyBioDoc, parseBio } from '@tms/domain/rich-text';
import { type FieldKind, normalizeField } from '@tms/domain/normalize-field';
import type { BioKind } from '@tms/domain/rich-text';
import type { FieldKinds } from './edit-form-kinds.js';

const comparableBio = (bio: BioKind, value: unknown): unknown => {
  if (value === null || value === undefined) {
    return null;
  }
  const parsed = parseBio(bio, value);
  if (!parsed.ok) {
    return value;
  }
  return isEmptyBioDoc(parsed.doc) ? null : parsed.doc.toJSON();
};

const comparableValue = (kind: FieldKind | undefined, value: unknown): unknown => {
  if (kind === undefined) {
    return value;
  }
  return kind.kind === 'rich-text'
    ? comparableBio(kind.bio, value)
    : normalizeField(kind, value);
};

export const comparableFormValues = (
  kinds: FieldKinds,
  values: Record<string, unknown>,
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(values).map(([name, value]) => [
      name,
      comparableValue(kinds[name], value),
    ]),
  );
