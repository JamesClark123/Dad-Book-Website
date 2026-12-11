/**
 * The admin edit forms' wire format (FR-013b; research R15), shared by the
 * server-rendered form markup, the JavaScript save, and the action's parser,
 * so a native (no-JS or pre-hydration) submission and a `useFetcher` save
 * post exactly the same fields:
 * - `field_<name>`: text and photo ids as typed, rich text as JSON; for a
 *   list, an empty marker that says the list was submitted;
 * - `field_<name>.<index>.<key>`: one input per list cell;
 * - `orig_<name>`: the hash of the value the form loaded.
 * A field whose `field_<name>` is absent was not submitted and is never
 * written; only a submitted empty value clears.
 */

export type EditFormRow = Record<string, string | null>;

export const fieldInputName = (name: string): string => `field_${name}`;

export const origInputName = (name: string): string => `orig_${name}`;

export const listCellInputName = (name: string, index: number, key: string): string =>
  `field_${name}.${String(index)}.${key}`;

// Bounded so a crafted index can't stand for an absurd row count.
const ROW_INDEX = /^\d{1,4}$/;

interface ListCell {
  readonly index: number;
  readonly key: string;
}

const parseListCell = (inputName: string, prefix: string): ListCell | null => {
  if (!inputName.startsWith(prefix)) {
    return null;
  }
  const [index, key, ...rest] = inputName.slice(prefix.length).split('.');
  if (index === undefined || !ROW_INDEX.test(index) || !key || rest.length > 0) {
    return null;
  }
  return { index: Number(index), key };
};

/** A list's rows from its `field_<name>.<index>.<key>` cells, in index order;
 * an empty cell reads as null, the same as the editor's state. */
export const listRowsFromForm = (form: FormData, name: string): EditFormRow[] => {
  const prefix = `${fieldInputName(name)}.`;
  const rows = new Map<number, EditFormRow>();
  for (const [inputName, value] of form.entries()) {
    const cell = parseListCell(inputName, prefix);
    if (cell === null || typeof value !== 'string') {
      continue;
    }
    const row = rows.get(cell.index) ?? {};
    row[cell.key] = value === '' ? null : value;
    rows.set(cell.index, row);
  }
  return [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row);
};

const isRichTextValue = (value: unknown): boolean =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const appendList = (form: FormData, name: string, rows: readonly EditFormRow[]) => {
  form.set(fieldInputName(name), '');
  rows.forEach((row, index) => {
    for (const [key, cell] of Object.entries(row)) {
      form.set(listCellInputName(name, index, key), cell ?? '');
    }
  });
};

const scalarText = (value: unknown): string =>
  value === null || value === undefined ? '' : String(value);

/** The FormData the JavaScript save posts — the same fields the rendered
 * form would submit natively. */
export const encodeEditForm = (
  values: Record<string, unknown>,
  origHashes: Record<string, string>,
): FormData => {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) {
    if (Array.isArray(value)) {
      appendList(form, name, value as readonly EditFormRow[]);
    } else {
      form.set(
        fieldInputName(name),
        isRichTextValue(value) ? JSON.stringify(value) : scalarText(value),
      );
    }
    const hash = origHashes[name];
    if (hash !== undefined) {
      form.set(origInputName(name), hash);
    }
  }
  return form;
};

const sameRows = (a: unknown, b: readonly EditFormRow[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * What the rendered form's inputs hold that the form state doesn't: edits
 * typed (or chosen) before hydration, which React keeps in the DOM but not
 * in state. Rich text is skipped — its editor only exists once hydrated.
 */
export const editsInForm = (
  form: FormData,
  values: Record<string, unknown>,
): Record<string, unknown> => {
  const edits: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(values)) {
    const raw = form.get(fieldInputName(name));
    if (typeof raw !== 'string' || isRichTextValue(value)) {
      continue;
    }
    if (Array.isArray(value)) {
      const rows = listRowsFromForm(form, name);
      if (!sameRows(value, rows)) {
        edits[name] = rows;
      }
      continue;
    }
    if (raw !== scalarText(value)) {
      edits[name] = raw === '' ? null : raw;
    }
  }
  return edits;
};
