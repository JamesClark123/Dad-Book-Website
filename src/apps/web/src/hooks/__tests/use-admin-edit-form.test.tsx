/**
 * useAdminEditForm through a real (stubbed) React Router: the JavaScript
 * save posts the wire format, "Saved." holds only until the next change, a
 * refusal keeps the edits, and unsaved edits guard in-app navigation and
 * page unloads.
 */

import { userEvent } from '@vitest/browser/context';
import { flushSync } from 'react-dom';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { createRoutesStub, Link } from 'react-router';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { AdminBookPage } from '../../pages/admin-book/index.js';
import type { FormSnapshot } from '../../server/edit-forms.js';
import { BOOK_FIELD_KINDS } from '../../utils/edit-form-kinds.js';
import {
  recordPreHydrationTextareas,
  takePreHydrationTextareas,
} from '../../utils/pre-hydration-textareas.js';
import {
  type AdminEditActionData,
  initialSnapshot,
  useAdminEditForm,
} from '../use-admin-edit-form.js';

const loaded = {
  values: { title: 'Stored', subtitle: null },
  origHashes: { title: 'h-title', subtitle: 'h-subtitle' },
};

describe('initialSnapshot (a refused native post re-renders what was typed)', () => {
  it('is the loader snapshot when there is no action data', () => {
    expect(initialSnapshot(loaded, undefined)).toBe(loaded);
    expect(initialSnapshot(loaded, { savedHashes: {} })).toBe(loaded);
  });

  it('overlays the submitted values and their hashes', () => {
    expect(
      initialSnapshot(loaded, {
        errors: { subtitle: 'x' },
        submitted: { values: { title: 'Typed' }, origHashes: { title: 'h-old' } },
      }),
    ).toEqual({
      values: { title: 'Typed', subtitle: null },
      origHashes: { title: 'h-old', subtitle: 'h-subtitle' },
    });
  });
});

const EMPTY_BOOK: FormSnapshot = {
  values: {
    title: 'Stored title',
    subtitle: null,
    blurb: null,
    coverPhotoId: null,
    retailerLinks: [],
  },
  origHashes: {
    title: 'h-title',
    subtitle: 'h-subtitle',
    blurb: 'h-blurb',
    coverPhotoId: 'h-cover',
    retailerLinks: 'h-links',
  },
};

const PhotosRoute = () => <h1>Photo library</h1>;

let snapshot: FormSnapshot = EMPTY_BOOK;

const EditRoute = () => {
  const form = useAdminEditForm(snapshot, BOOK_FIELD_KINDS);
  return (
    <>
      <Link to="/admin/photos">Photos</Link>
      <AdminBookPage form={form} coverOptions={[]} />
    </>
  );
};

let posted: FormData[] = [];
let answer: AdminEditActionData = {};

const makeStub = () =>
  createRoutesStub([
    {
      path: '/admin/book',
      Component: EditRoute,
      action: async ({ request }) => {
        posted.push(await request.formData());
        return { ...answer }; // a fresh response each time, like the wire
      },
    },
    { path: '/admin/photos', Component: PhotosRoute },
  ]);

/** The markup the server would send (rendered once, then discarded). */
const renderedMarkup = async (element: ReactElement): Promise<string> => {
  const scratch = document.createElement('div');
  const root = createRoot(scratch);
  flushSync(() => root.render(element));
  await expect.poll(() => scratch.querySelector('form')).not.toBeNull();
  const html = scratch.innerHTML;
  root.unmount();
  return html;
};

const mountForm = () => {
  const Stub = makeStub();
  return render(<Stub initialEntries={['/admin/book']} />);
};

beforeEach(() => {
  snapshot = EMPTY_BOOK;
  posted = [];
  answer = { savedHashes: { title: 'h-new-title' } };
});

afterEach(() => {
  vi.restoreAllMocks();
  takePreHydrationTextareas(); // never leave a recording to the next test
});

describe('useAdminEditForm', () => {
  it('saves the wire format; "Saved." clears on the next change', async () => {
    const screen = await mountForm();
    const title = screen.getByLabelText('Title', { exact: true });
    await userEvent.fill(title.element() as HTMLInputElement, 'New title');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await expect.element(screen.getByText('Saved.')).toBeInTheDocument();
    const form = posted[0] as FormData;
    expect(form.get('field_title')).toBe('New title');
    expect(form.get('orig_title')).toBe('h-title');
    expect(form.get('field_retailerLinks')).toBe('');
    await userEvent.type(title.element() as HTMLInputElement, '!');
    await expect.element(screen.getByText('Saved.')).not.toBeInTheDocument();
    // The second save carries the hash the first one returned.
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await expect.element(screen.getByText('Saved.')).toBeInTheDocument();
    expect((posted[1] as FormData).get('orig_title')).toBe('h-new-title');
  });

  it('a refused save shows the field error and keeps the edit', async () => {
    answer = { errors: { title: 'Too long.' } };
    const screen = await mountForm();
    const title = screen.getByLabelText('Title', { exact: true });
    await userEvent.fill(title.element() as HTMLInputElement, 'Rejected title');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await expect.element(screen.getByText('Too long.')).toBeInTheDocument();
    await expect.element(title).toHaveValue('Rejected title');
    expect(screen.container.textContent).not.toContain('Saved.');
  });

  it('asks before an in-app navigation drops unsaved edits', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const screen = await mountForm();
    await userEvent.fill(
      screen.getByLabelText('Title', { exact: true }).element() as HTMLInputElement,
      'Unsaved',
    );
    await userEvent.click(screen.getByRole('link', { name: 'Photos' }));
    await expect.poll(() => confirm.mock.calls.length).toBe(1);
    await expect
      .element(screen.getByLabelText('Title', { exact: true }))
      .toHaveValue('Unsaved');
    confirm.mockReturnValue(true);
    await userEvent.click(screen.getByRole('link', { name: 'Photos' }));
    await expect
      .element(screen.getByRole('heading', { name: 'Photo library' }))
      .toBeInTheDocument();
  });

  it('navigates freely with nothing unsaved, and guards unloads only while dirty', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const screen = await mountForm();
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(false);
    await userEvent.fill(
      screen.getByLabelText('Title', { exact: true }).element() as HTMLInputElement,
      'Unsaved',
    );
    await expect.poll(unload).toBe(true);
    await userEvent.fill(
      screen.getByLabelText('Title', { exact: true }).element() as HTMLInputElement,
      'Stored title',
    );
    await expect.poll(unload).toBe(false);
    await userEvent.click(screen.getByRole('link', { name: 'Photos' }));
    await expect
      .element(screen.getByRole('heading', { name: 'Photo library' }))
      .toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('adopts what was typed into the server-rendered form before hydration', async () => {
    const Stub = makeStub();
    const container = document.createElement('div');
    document.body.append(container);
    container.innerHTML = await renderedMarkup(<Stub initialEntries={['/admin/book']} />);
    const title = () =>
      container.querySelector('input[name="field_title"]') as HTMLInputElement;
    title().value = 'Typed before hydration';
    const root = hydrateRoot(container, <Stub initialEntries={['/admin/book']} />);
    try {
      const subtitle = container.querySelector(
        'input[name="field_subtitle"]',
      ) as HTMLInputElement;
      // Re-rendering after hydration must not put the stored title back.
      await userEvent.fill(subtitle, 'A subtitle');
      expect(title().value).toBe('Typed before hydration');
      await userEvent.click(
        container.querySelector('button[type="submit"]') as HTMLButtonElement,
      );
      await expect.poll(() => posted.length).toBe(1);
      expect((posted[0] as FormData).get('field_title')).toBe('Typed before hydration');
      expect((posted[0] as FormData).get('field_subtitle')).toBe('A subtitle');
    } finally {
      root.unmount();
      container.remove();
    }
  });
  it('keeps a Blurb edit typed before hydration, which hydration resets', async () => {
    snapshot = {
      ...EMPTY_BOOK,
      values: { ...EMPTY_BOOK.values, blurb: 'Stored blurb.' },
    };
    const Stub = makeStub();
    const container = document.createElement('div');
    document.body.append(container);
    container.innerHTML = await renderedMarkup(<Stub initialEntries={['/admin/book']} />);
    const blurb = () =>
      container.querySelector('textarea[name="field_blurb"]') as HTMLTextAreaElement;
    blurb().value = 'Typed before';
    recordPreHydrationTextareas(); // what entry.client does before hydrateRoot
    // Typing goes on while the JavaScript hydrates.
    blurb().value = 'Typed before hydration.';
    blurb().dispatchEvent(new Event('input', { bubbles: true }));
    const root = hydrateRoot(container, <Stub initialEntries={['/admin/book']} />);
    try {
      await expect.poll(() => blurb().value).toBe('Typed before hydration.');
      await userEvent.click(
        container.querySelector('button[type="submit"]') as HTMLButtonElement,
      );
      await expect.poll(() => posted.length).toBe(1);
      expect((posted[0] as FormData).get('field_blurb')).toBe('Typed before hydration.');
      // The record is taken once: a later mount adopts nothing from it.
      expect(takePreHydrationTextareas().size).toBe(0);
    } finally {
      root.unmount();
      container.remove();
    }
  });

  it('an edit reverted to empty is not unsaved: no prompt, "Saved." returns', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const screen = await mountForm();
    const subtitle = screen.getByLabelText('Subtitle (optional)', { exact: true });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await expect.element(screen.getByText('Saved.')).toBeInTheDocument();
    await userEvent.type(subtitle.element() as HTMLInputElement, 'x');
    await expect.element(screen.getByText('Saved.')).not.toBeInTheDocument();
    await userEvent.clear(subtitle.element() as HTMLInputElement);
    // '' stores as the loaded null: nothing is unsaved.
    await expect.element(screen.getByText('Saved.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Photos' }));
    await expect
      .element(screen.getByRole('heading', { name: 'Photo library' }))
      .toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
  });
});
