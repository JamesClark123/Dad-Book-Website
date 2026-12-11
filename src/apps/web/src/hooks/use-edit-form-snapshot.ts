/**
 * useEditFormSnapshot (T046; FR-013b; research R15): owns an edit form's
 * values and `orig_<field>` hashes as ONE snapshot taken from loader data at
 * mount — NEVER re-read from revalidated loader data, so another admin's
 * newer save can't silently become "what this form loaded". After a
 * successful save, `applySaved` replaces only the hashes the action
 * reported writing; a refused save changes no hash (saves are
 * all-or-nothing).
 * - It also keeps the values the server last confirmed (`savedValues`: the
 *   loaded values, then whatever a successful save submitted), so the form
 *   knows when it holds unsaved edits (`dirty`). Both sides are compared as
 *   the server would store them (`comparableFormValues`), so an edit that
 *   is reverted — an emptied field, an undone bio edit — is not unsaved.
 */

import { useCallback, useMemo, useState } from 'react';
import type { FormSnapshot } from '../server/edit-forms.js';
import { comparableFormValues } from '../utils/comparable-form-values.js';
import type { FieldKinds } from '../utils/edit-form-kinds.js';

export interface EditFormSnapshot {
  readonly values: Record<string, unknown>;
  readonly origHashes: Record<string, string>;
  /** True while the values differ from what the server last confirmed. */
  readonly dirty: boolean;
  readonly setValue: (name: string, value: unknown) => void;
  /** A successful save: adopt its hashes; the submitted values are saved. */
  readonly applySaved: (
    savedHashes: Record<string, string>,
    submittedValues: Record<string, unknown> | undefined,
  ) => void;
}

interface SnapshotState extends FormSnapshot {
  readonly savedValues: Record<string, unknown>;
}

/** Edit-form values are JSON-shaped (strings, nulls, rows, bio documents). */
export const sameFormValues = (
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): boolean => JSON.stringify(a) === JSON.stringify(b);

/** True while `values` would store differently from `savedValues`. */
export const holdsUnsavedEdits = (
  kinds: FieldKinds,
  values: Record<string, unknown>,
  savedValues: Record<string, unknown>,
): boolean =>
  !sameFormValues(
    comparableFormValues(kinds, values),
    comparableFormValues(kinds, savedValues),
  );

const withValue = (
  state: SnapshotState,
  name: string,
  value: unknown,
): SnapshotState => ({
  ...state,
  values: { ...state.values, [name]: value },
});

const withSaved = (
  state: SnapshotState,
  savedHashes: Record<string, string>,
  submittedValues: Record<string, unknown> | undefined,
): SnapshotState => ({
  ...state,
  origHashes: { ...state.origHashes, ...savedHashes },
  savedValues: submittedValues ?? state.savedValues,
});

/**
 * @param initial what the form renders first (loader data, or a refused
 *   native submission's values over it).
 * @param kinds the form's field kinds, for comparing values as stored.
 * @param confirmed what the server holds as far as this form knows; it
 *   differs from `initial.values` only after a refused native submission.
 */
export const useEditFormSnapshot = (
  initial: FormSnapshot,
  kinds: FieldKinds,
  confirmed: Record<string, unknown> = initial.values,
): EditFormSnapshot => {
  // Initialized once: useState ignores later arguments, which is exactly
  // the snapshot semantic (research R15).
  const [state, setState] = useState<SnapshotState>(() => ({
    ...initial,
    savedValues: confirmed,
  }));
  const setValue = useCallback((name: string, value: unknown) => {
    setState((current) => withValue(current, name, value));
  }, []);
  const applySaved = useCallback(
    (
      savedHashes: Record<string, string>,
      submittedValues: Record<string, unknown> | undefined,
    ) => {
      setState((current) => withSaved(current, savedHashes, submittedValues));
    },
    [],
  );
  const dirty = useMemo(
    () => holdsUnsavedEdits(kinds, state.values, state.savedValues),
    [kinds, state.values, state.savedValues],
  );
  return {
    values: state.values,
    origHashes: state.origHashes,
    dirty,
    setValue,
    applySaved,
  };
};
