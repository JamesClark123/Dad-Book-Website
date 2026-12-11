/**
 * Shared admin edit-form Views (T047–T049): the form frame, labelled text
 * fields, photo pickers over the loader's eligible options, a list editor
 * for link rows, and the save bar. Pure presentation — values and callbacks
 * come from the owning page, which gets them from the route's form
 * snapshot (FR-013b).
 * - `AdminEditFormView` is a real `<form method="post">` whose inputs carry
 *   the wire names (`utils/edit-form-encoding.ts`) and whose hidden
 *   `orig_<field>` inputs come from the snapshot, so a submission before
 *   hydration or without JavaScript posts the same fields to the same
 *   action; once hydrated, submit is intercepted and handed to `onSave`.
 * - A 401 renders inline as the session-ended message while every input
 *   keeps its value (research R17). "Saved." shows only while the inputs
 *   still match what was saved.
 */

import { Button, Input, Label, Textarea } from '@tms/components-react';
import type { FormEvent, ReactNode, RefObject } from 'react';
import type { PhotoOption } from '../server/photo-pickers.js';
import {
  type EditFormRow,
  fieldInputName,
  listCellInputName,
  origInputName,
} from '../utils/edit-form-encoding.js';

export const SESSION_ENDED_MESSAGE =
  'Your session has ended. Sign in again in a new tab, then resubmit.';

/** What a page needs from the route's edit-form hook. */
export interface EditFormState {
  readonly values: Record<string, unknown>;
  readonly origHashes: Record<string, string>;
  readonly setValue: (name: string, value: unknown) => void;
  readonly errors: Record<string, string>;
  readonly saving: boolean;
  readonly saved: boolean;
  readonly sessionEnded: boolean;
  readonly formError: string | null;
  /** The rendered `<form>`, so edits typed before hydration can be adopted. */
  readonly formRef: RefObject<HTMLFormElement | null>;
  readonly onSave: () => void;
}

const FieldError = ({
  id,
  message,
}: {
  readonly id: string;
  readonly message: string;
}) => (
  <p id={id} role="alert" className="text-destructive text-sm">
    {message}
  </p>
);

const saveWithScript = (event: FormEvent<HTMLFormElement>, onSave: () => void) => {
  event.preventDefault();
  onSave();
};

export interface AdminEditFormViewProps {
  readonly form: EditFormState;
  readonly title: string;
  readonly children: ReactNode;
}

export const AdminEditFormView = ({ form, title, children }: AdminEditFormViewProps) => (
  <form
    ref={form.formRef}
    method="post"
    className="flex max-w-2xl flex-col gap-6"
    onSubmit={(event) => saveWithScript(event, form.onSave)}
  >
    <h1 className="font-semibold text-2xl text-foreground">{title}</h1>
    {Object.entries(form.origHashes).map(([name, hash]) => (
      <input key={name} type="hidden" name={origInputName(name)} value={hash} />
    ))}
    {children}
    <SaveBarView
      saving={form.saving}
      saved={form.saved}
      sessionEnded={form.sessionEnded}
      formError={form.formError}
    />
  </form>
);

export interface TextFieldViewProps {
  readonly id: string;
  /** The form field this input posts (`field_<name>`). */
  readonly name: string;
  readonly label: string;
  readonly value: string | null;
  readonly onChange: (value: string) => void;
  readonly error?: string | null;
  readonly multiline?: boolean;
}

export const TextFieldView = ({
  id,
  name,
  label,
  value,
  onChange,
  error = null,
  multiline = false,
}: TextFieldViewProps) => {
  const shared = {
    id,
    name: fieldInputName(name),
    value: value ?? '',
    'aria-invalid': error === null ? undefined : true,
    'aria-describedby': error === null ? undefined : `${id}-error`,
  } as const;
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {multiline ? (
        <Textarea {...shared} onChange={(event) => onChange(event.currentTarget.value)} />
      ) : (
        <Input {...shared} onChange={(event) => onChange(event.currentTarget.value)} />
      )}
      {error !== null && <FieldError id={`${id}-error`} message={error} />}
    </div>
  );
};

const SELECT_CLASS =
  'h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50';

const Thumbnail = ({ src }: { readonly src: string | null | undefined }) =>
  src == null ? null : (
    <img
      src={src}
      alt=""
      width={48}
      height={48}
      className="h-12 w-12 shrink-0 rounded object-cover"
    />
  );

export interface PhotoSelectViewProps {
  readonly id: string;
  /** The form field this select posts (`field_<name>`). */
  readonly name: string;
  readonly label: string;
  readonly value: string | null;
  readonly onChange: (value: string | null) => void;
  readonly options: readonly PhotoOption[];
  readonly error?: string | null;
}

export const PhotoSelectView = ({
  id,
  name,
  label,
  value,
  onChange,
  options,
  error = null,
}: PhotoSelectViewProps) => {
  const selected = options.find((option) => option.id === value) ?? null;
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-3">
        <select
          id={id}
          name={fieldInputName(name)}
          value={value ?? ''}
          onChange={(event) =>
            onChange(event.currentTarget.value === '' ? null : event.currentTarget.value)
          }
          aria-invalid={error === null ? undefined : true}
          aria-describedby={error === null ? undefined : `${id}-error`}
          className={SELECT_CLASS}
        >
          <option value="">None</option>
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <Thumbnail src={selected?.thumbnail} />
      </div>
      {error !== null && <FieldError id={`${id}-error`} message={error} />}
    </div>
  );
};

export type LinkRow = EditFormRow;

/** One entry of a fixed choice set: what is posted, what is shown, and an
 * optional preview image of the chosen entry. */
export interface ListChoice {
  readonly value: string;
  readonly label: string;
  readonly thumbnail?: string | null;
}

export interface LinkListColumn {
  readonly key: string;
  readonly label: string;
  /** A fixed choice set renders a select instead of an input. */
  readonly choices?: readonly ListChoice[];
}

export interface LinkListViewProps {
  readonly idPrefix: string;
  /** The list field these rows post (`field_<name>.<index>.<key>`). */
  readonly name: string;
  readonly label: string;
  readonly rows: readonly LinkRow[];
  readonly onChange: (rows: readonly LinkRow[]) => void;
  readonly columns: readonly LinkListColumn[];
  readonly addLabel: string;
  readonly error?: string | null;
}

const withCell = (
  rows: readonly LinkRow[],
  index: number,
  key: string,
  value: string,
): readonly LinkRow[] =>
  rows.map((row, rowIndex) =>
    rowIndex === index ? { ...row, [key]: value === '' ? null : value } : row,
  );

const emptyRow = (columns: readonly LinkListColumn[]): LinkRow =>
  Object.fromEntries(columns.map((column) => [column.key, null]));

interface ListCellViewProps {
  readonly id: string;
  readonly inputName: string;
  readonly column: LinkListColumn;
  readonly value: string | null;
  readonly onChange: (value: string) => void;
}

const ListCellView = ({ id, inputName, column, value, onChange }: ListCellViewProps) => {
  if (column.choices === undefined) {
    return (
      <Input
        id={id}
        name={inputName}
        value={value ?? ''}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    );
  }
  const chosen = column.choices.find((choice) => choice.value === value);
  return (
    <div className="flex items-center gap-3">
      <select
        id={id}
        name={inputName}
        value={value ?? ''}
        onChange={(event) => onChange(event.currentTarget.value)}
        className={SELECT_CLASS}
      >
        <option value="">Choose…</option>
        {column.choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
      <Thumbnail src={chosen?.thumbnail} />
    </div>
  );
};

export const LinkListView = ({
  idPrefix,
  name,
  label,
  rows,
  onChange,
  columns,
  addLabel,
  error = null,
}: LinkListViewProps) => (
  <fieldset
    className="flex flex-col gap-3"
    aria-describedby={error === null ? undefined : `${idPrefix}-error`}
  >
    <legend className="font-medium text-sm">{label}</legend>
    {/* Marks the list as submitted, so removing every row clears it. */}
    <input type="hidden" name={fieldInputName(name)} value="" />
    {rows.map((row, index) => (
      <div
        // Rows have no identity beyond their position in the list.
        key={`${idPrefix}-${String(index)}`}
        className="flex flex-wrap items-end gap-2"
      >
        {columns.map((column) => (
          <div key={column.key} className="flex min-w-40 flex-1 flex-col gap-1">
            <Label htmlFor={`${idPrefix}-${index}-${column.key}`}>{column.label}</Label>
            <ListCellView
              id={`${idPrefix}-${index}-${column.key}`}
              inputName={listCellInputName(name, index, column.key)}
              column={column}
              value={row[column.key] ?? null}
              onChange={(value) => onChange(withCell(rows, index, column.key, value))}
            />
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          onClick={() => onChange(rows.filter((_, rowIndex) => rowIndex !== index))}
        >
          Remove
        </Button>
      </div>
    ))}
    <div>
      <Button
        type="button"
        variant="secondary"
        onClick={() => onChange([...rows, emptyRow(columns)])}
      >
        {addLabel}
      </Button>
    </div>
    {error !== null && <FieldError id={`${idPrefix}-error`} message={error} />}
  </fieldset>
);

export interface SaveBarViewProps {
  readonly saving: boolean;
  readonly saved: boolean;
  readonly sessionEnded: boolean;
  readonly formError: string | null;
}

export const SaveBarView = ({
  saving,
  saved,
  sessionEnded,
  formError,
}: SaveBarViewProps) => (
  <div className="flex items-center gap-4">
    <Button type="submit" disabled={saving}>
      {saving ? 'Saving…' : 'Save'}
    </Button>
    {saved && !saving && (
      <p role="status" className="text-primary text-sm">
        Saved.
      </p>
    )}
    {sessionEnded && (
      <p role="alert" className="text-destructive text-sm">
        {SESSION_ENDED_MESSAGE}
      </p>
    )}
    {formError !== null && (
      <p role="alert" className="text-destructive text-sm">
        {formError}
      </p>
    )}
  </div>
);
