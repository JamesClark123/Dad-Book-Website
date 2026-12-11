/**
 * AdminAuthorPage: the About-photos picker lists photos by label (alt text
 * or file name) with a thumbnail of the chosen one — never raw ids — and
 * the bios post through hidden fields alongside the other inputs.
 */

import { userEvent } from '@vitest/browser/context';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { storyForm } from '../../../test-support/edit-form-fixtures.js';
import { AdminAuthorPage, photoChoices } from '../admin-author-page.js';

const PHOTO_A = '3f1c9a2e-0000-4000-8000-00000000000a';
const PHOTO_B = '3f1c9a2e-0000-4000-8000-00000000000b';
const THUMB =
  'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2248%22 height=%2248%22/%3E';

const options = [
  { id: PHOTO_A, label: 'Jane at the harbour', width: 800, thumbnail: THUMB },
  { id: PHOTO_B, label: 'IMG_0042.heic', width: 1200, thumbnail: null },
];

const EMPTY_BIO = { type: 'doc', content: [{ type: 'paragraph' }] };

const form = storyForm({
  name: 'Jane',
  shortBio: EMPTY_BIO,
  fullBio: EMPTY_BIO,
  headshotPhotoId: null,
  aboutPhotos: [{ photoId: PHOTO_A, caption: null }],
});

describe('AdminAuthorPage', () => {
  it('maps photo options to labelled choices with thumbnails', () => {
    expect(photoChoices(options)).toEqual([
      { value: PHOTO_A, label: 'Jane at the harbour', thumbnail: THUMB },
      { value: PHOTO_B, label: 'IMG_0042.heic', thumbnail: null },
    ]);
  });

  it('the About-photos picker shows labels and the chosen photo’s thumbnail', async () => {
    const screen = await render(
      <AdminAuthorPage
        form={form}
        headshotOptions={options}
        aboutPhotoOptions={options}
      />,
    );
    const picker = screen.getByLabelText('Photo', { exact: true });
    const labels = [...(picker.element() as HTMLSelectElement).options].map(
      (option) => option.textContent,
    );
    expect(labels).toEqual(['Choose…', 'Jane at the harbour', 'IMG_0042.heic']);
    expect(screen.container.textContent).not.toContain(PHOTO_A);
    const row = (picker.element() as HTMLElement).parentElement as HTMLElement;
    expect(row.querySelector('img')?.getAttribute('src')).toBe(THUMB);
    await userEvent.selectOptions(picker.element() as HTMLSelectElement, PHOTO_B);
    expect(form.setValue).toHaveBeenCalledWith('aboutPhotos', [
      { photoId: PHOTO_B, caption: null },
    ]);
  });

  it('posts every field natively, the bios as JSON', async () => {
    const screen = await render(
      <AdminAuthorPage
        form={form}
        headshotOptions={options}
        aboutPhotoOptions={options}
      />,
    );
    const data = new FormData(screen.container.querySelector('form') as HTMLFormElement);
    expect(data.get('field_name')).toBe('Jane');
    expect(JSON.parse(String(data.get('field_shortBio')))).toEqual(EMPTY_BIO);
    expect(data.get('field_aboutPhotos.0.photoId')).toBe(PHOTO_A);
    expect(data.get('orig_fullBio')).toBe('hash-fullBio');
  });
});
