/**
 * useAdminEditForm (T046): the route-side wiring every admin edit form
 * shares — the mount snapshot (useEditFormSnapshot), a `useFetcher` submit
 * of the same fields the rendered form posts natively, adopting the
 * action's `savedHashes` after a successful save (and ONLY then; refusals
 * change no hash), and surfacing field errors, the form error, and the 401
 * session-ended state while the inputs keep their values (FR-013b;
 * research R15/R17).
 * - Works before hydration and without JavaScript: a native post renders
 *   the route with action data, and a refused one re-renders what the
 *   admin submitted (`submitted`) instead of the stored values. On mount,
 *   edits typed into the server-rendered inputs before hydration are
 *   adopted into the form state, so they are neither reverted nor lost —
 *   textareas included, from the values `entry.client` recorded before
 *   hydration reset them (utils/pre-hydration-textareas.ts).
 * - "Saved." holds only while the values still equal what was saved; the
 *   next change clears it. While edits are unsaved, leaving the page asks
 *   first (useUnsavedChangesGuard).
 */

import { type RefObject, useCallback, useEffect, useRef } from 'react';
import { useActionData, useFetcher } from 'react-router';
import type { FormSnapshot } from '../server/edit-forms.js';
import type { FieldKinds } from '../utils/edit-form-kinds.js';
import { takePreHydrationTextareas } from '../utils/pre-hydration-textareas.js';
import { editsInForm, encodeEditForm } from '../utils/edit-form-encoding.js';
import type { EditFormState } from '../views/admin-form-views.js';
import { type EditFormSnapshot, useEditFormSnapshot } from './use-edit-form-snapshot.js';
import { useUnsavedChangesGuard } from './use-unsaved-changes-guard.js';

export interface AdminEditActionData {
  readonly savedHashes?: Record<string, string>;
  readonly errors?: Record<string, string>;
  readonly sessionEnded?: boolean;
  /** A refusal's submitted values and hashes (content-action.ts). */
  readonly submitted?: FormSnapshot;
}

export type AdminEditForm = EditFormState;

const succeeded = (data: AdminEditActionData | undefined): boolean =>
  data?.savedHashes !== undefined && Object.keys(data.errors ?? {}).length === 0;

/** After a refused native post, the form shows what was submitted. */
export const initialSnapshot = (
  loaded: FormSnapshot,
  actionData: AdminEditActionData | undefined,
): FormSnapshot => {
  const submitted = actionData?.submitted;
  if (submitted === undefined) {
    return loaded;
  }
  return {
    values: { ...loaded.values, ...submitted.values },
    origHashes: { ...loaded.origHashes, ...submitted.origHashes },
  };
};

const adoptSaved = (
  data: AdminEditActionData | undefined,
  lastAdopted: { current: AdminEditActionData | undefined },
  submittedValues: Record<string, unknown> | undefined,
  applySaved: EditFormSnapshot['applySaved'],
): void => {
  if (data === undefined || data === lastAdopted.current) {
    return;
  }
  lastAdopted.current = data;
  if (succeeded(data)) {
    applySaved(data.savedHashes ?? {}, submittedValues);
  }
};

/** The form's inputs, with textareas as typed before hydration reset them. */
const preHydrationFormData = (form: HTMLFormElement): FormData => {
  const data = new FormData(form);
  for (const [name, value] of takePreHydrationTextareas()) {
    data.set(name, value);
  }
  return data;
};

const adoptPreHydrationEdits = (
  form: HTMLFormElement | null,
  values: Record<string, unknown>,
  setValue: (name: string, value: unknown) => void,
): void => {
  if (form === null) {
    return;
  }
  const edits = editsInForm(preHydrationFormData(form), values);
  for (const [name, value] of Object.entries(edits)) {
    setValue(name, value);
  }
};

/** Runs once, right after hydration, against the server-rendered inputs. */
const useAdoptPreHydrationEdits = (
  formRef: RefObject<HTMLFormElement | null>,
  form: EditFormSnapshot,
): void => {
  const mountValues = useRef(form.values);
  const { setValue } = form;
  useEffect(
    () => adoptPreHydrationEdits(formRef.current, mountValues.current, setValue),
    [formRef, setValue],
  );
};

export const useAdminEditForm = (
  loaded: FormSnapshot,
  kinds: FieldKinds,
): AdminEditForm => {
  const actionData = useActionData<AdminEditActionData>();
  const form = useEditFormSnapshot(
    initialSnapshot(loaded, actionData),
    kinds,
    loaded.values,
  );
  const fetcher = useFetcher<AdminEditActionData>();
  const formRef = useRef<HTMLFormElement | null>(null);
  const lastAdopted = useRef<AdminEditActionData | undefined>(undefined);
  const lastSubmitted = useRef<Record<string, unknown> | undefined>(undefined);
  const data = fetcher.data ?? actionData;
  const { applySaved, values, origHashes } = form;
  useAdoptPreHydrationEdits(formRef, form);
  useEffect(
    () => adoptSaved(data, lastAdopted, lastSubmitted.current, applySaved),
    [data, applySaved],
  );
  useUnsavedChangesGuard(form.dirty);
  const onSave = useCallback(() => {
    lastSubmitted.current = values;
    void fetcher.submit(encodeEditForm(values, origHashes), { method: 'post' });
  }, [fetcher.submit, values, origHashes]);
  const errors = data?.errors ?? {};
  const saving = fetcher.state !== 'idle';
  return {
    values,
    origHashes,
    setValue: form.setValue,
    errors,
    saving,
    saved: !saving && succeeded(data) && !form.dirty,
    sessionEnded: data?.sessionEnded === true,
    formError: errors.form ?? null,
    formRef,
    onSave,
  };
};
