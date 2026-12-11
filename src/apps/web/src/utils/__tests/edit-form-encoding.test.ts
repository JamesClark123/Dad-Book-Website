import { describe, expect, it } from 'vitest';
import {
  editsInForm,
  encodeEditForm,
  fieldInputName,
  listCellInputName,
  listRowsFromForm,
  origInputName,
} from '../edit-form-encoding.js';

const values = {
  title: 'T',
  subtitle: null,
  links: [{ name: 'Shop', url: null }],
  bio: { type: 'doc', content: [] },
};

describe('the edit-form wire format (research R15)', () => {
  it('names fields, list cells, and hashes', () => {
    expect(fieldInputName('title')).toBe('field_title');
    expect(origInputName('title')).toBe('orig_title');
    expect(listCellInputName('links', 3, 'url')).toBe('field_links.3.url');
  });

  it('encodes text, null, list cells under a marker, and rich text as JSON', () => {
    const form = encodeEditForm(values, { title: 'h1', links: 'h2' });
    expect([...form.entries()]).toEqual([
      ['field_title', 'T'],
      ['orig_title', 'h1'],
      ['field_subtitle', ''],
      ['field_links', ''],
      ['field_links.0.name', 'Shop'],
      ['field_links.0.url', ''],
      ['orig_links', 'h2'],
      ['field_bio', '{"type":"doc","content":[]}'],
    ]);
  });

  it('reads list rows back, empty cells as null, files ignored', () => {
    const form = encodeEditForm(values, {});
    form.set('field_links.1.name', new File(['x'], 'x.txt'));
    expect(listRowsFromForm(form, 'links')).toEqual([{ name: 'Shop', url: null }]);
    expect(listRowsFromForm(form, 'missing')).toEqual([]);
  });
});

describe('editsInForm: what the inputs hold that the state does not', () => {
  it('finds nothing in a form that matches the state', () => {
    expect(editsInForm(encodeEditForm(values, {}), values)).toEqual({});
  });

  it('finds text typed before hydration, a cleared field, and an edited list', () => {
    const form = encodeEditForm(values, {});
    form.set('field_title', '');
    form.set('field_subtitle', 'Typed early');
    form.set('field_links.0.url', 'https://shop.example');
    form.set('field_bio', '{"type":"doc","content":[{"type":"paragraph"}]}');
    expect(editsInForm(form, values)).toEqual({
      title: null,
      subtitle: 'Typed early',
      links: [{ name: 'Shop', url: 'https://shop.example' }],
    });
  });

  it('skips fields the form does not render', () => {
    expect(editsInForm(new FormData(), values)).toEqual({});
  });
});
