/**
 * What the admin typed into the server-rendered form's textareas before
 * hydration. React keeps a pre-hydration edit in an `<input>` (its
 * hydration never overwrites `.value`), but hydrating a `<textarea>` resets
 * `.value` to the server-rendered text whenever that text is non-empty, so
 * an edit to an existing multi-line field (the Blurb) would be gone before
 * the edit form could adopt it.
 * - `entry.client` calls `recordPreHydrationTextareas()` right before
 *   `hydrateRoot`: it records every named form textarea's value and keeps
 *   following their `input` events until the edit form takes the record.
 * - The edit form's mount effect calls `takePreHydrationTextareas()` once:
 *   it gets the values (only on the page that was hydrated) and recording
 *   stops. Later mounts (client-side navigations) get nothing.
 */

interface Recording {
  readonly pathname: string;
  readonly values: Map<string, string>;
  readonly root: Document;
}

let recording: Recording | null = null;

const recordTextarea = (target: EventTarget | null): void => {
  if (
    recording !== null &&
    target instanceof HTMLTextAreaElement &&
    recording.values.has(target.name)
  ) {
    recording.values.set(target.name, target.value);
  }
};

const onInput = (event: Event): void => recordTextarea(event.target);

const stopRecording = (): void => {
  recording?.root.removeEventListener('input', onInput, true);
  recording = null;
};

/** Starts recording; call immediately before `hydrateRoot`. */
export const recordPreHydrationTextareas = (root: Document = document): void => {
  stopRecording();
  const values = new Map<string, string>();
  for (const textarea of root.querySelectorAll<HTMLTextAreaElement>(
    'form textarea[name]',
  )) {
    values.set(textarea.name, textarea.value);
  }
  if (values.size === 0) {
    return;
  }
  recording = { pathname: root.location.pathname, values, root };
  root.addEventListener('input', onInput, true);
};

/** The recorded values (input name → value) for the hydrated page, once. */
export const takePreHydrationTextareas = (
  pathname: string = window.location.pathname,
): ReadonlyMap<string, string> => {
  const taken = recording?.pathname === pathname ? recording.values : new Map();
  stopRecording();
  return taken;
};
