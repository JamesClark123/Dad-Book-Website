/**
 * Story/test fixtures for the admin edit-form pages: an `EditFormState`
 * like the one `useAdminEditForm` hands a page, with mock callbacks and a
 * stable fake `orig_` hash per field.
 */

import { createRef } from 'react';
import { fn } from 'storybook/test';
import type { EditFormState } from '../views/admin-form-views.js';

export const storyForm = (
  values: Record<string, unknown>,
  overrides: Partial<EditFormState> = {},
): EditFormState => ({
  values,
  origHashes: Object.fromEntries(
    Object.keys(values).map((name) => [name, `hash-${name}`]),
  ),
  setValue: fn(),
  errors: {},
  saving: false,
  saved: false,
  sessionEnded: false,
  formError: null,
  formRef: createRef<HTMLFormElement>(),
  onSave: fn(),
  ...overrides,
});
