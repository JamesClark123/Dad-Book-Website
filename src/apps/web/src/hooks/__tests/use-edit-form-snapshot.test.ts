import { describe, expect, it } from 'vitest';
import { AUTHOR_FIELD_KINDS, BOOK_FIELD_KINDS } from '../../utils/edit-form-kinds.js';
import { holdsUnsavedEdits, sameFormValues } from '../use-edit-form-snapshot.js';

describe('sameFormValues (dirty tracking)', () => {
  it('compares JSON-shaped values structurally', () => {
    expect(sameFormValues({ a: [{ x: null }] }, { a: [{ x: null }] })).toBe(true);
    expect(sameFormValues({ a: 'x' }, { a: 'y' })).toBe(false);
  });
});

/** A bio as the server stores it: link marks carry only `href`. */
const storedBio = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Read ' },
        {
          type: 'text',
          text: 'my blog',
          marks: [{ type: 'link', attrs: { href: 'https://blog.example' } }],
        },
      ],
    },
  ],
};

/** The same bio from TipTap's `getJSON()` after an edit and its undo. */
const tipTapBio = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Read ' },
        {
          type: 'text',
          text: 'my blog',
          marks: [
            {
              type: 'link',
              attrs: {
                href: 'https://blog.example',
                target: '_blank',
                rel: 'noopener noreferrer nofollow',
                class: null,
              },
            },
          ],
        },
      ],
    },
  ],
};

const EMPTY_DOC = { type: 'doc', content: [{ type: 'paragraph' }] };

describe('holdsUnsavedEdits (values compared as the server stores them)', () => {
  const saved = { title: 'Stored', subtitle: null, blurb: 'Line one.\nLine two.' };

  it('an emptied Subtitle equals the loaded null', () => {
    expect(holdsUnsavedEdits(BOOK_FIELD_KINDS, { ...saved, subtitle: '' }, saved)).toBe(
      false,
    );
    expect(holdsUnsavedEdits(BOOK_FIELD_KINDS, { ...saved, subtitle: '  ' }, saved)).toBe(
      false,
    );
    expect(holdsUnsavedEdits(BOOK_FIELD_KINDS, { ...saved, subtitle: 'x' }, saved)).toBe(
      true,
    );
  });

  it('list rows compare as stored: empty rows and blank cells ignored', () => {
    const lists = { retailerLinks: [{ name: 'Shop', url: 'https://shop.example' }] };
    const edited = {
      retailerLinks: [
        { url: 'https://shop.example', name: 'Shop' },
        { name: '', url: null },
      ],
    };
    expect(holdsUnsavedEdits(BOOK_FIELD_KINDS, edited, lists)).toBe(false);
  });

  it('a bio with a link, after edit + undo, equals the stored bio', () => {
    expect(
      holdsUnsavedEdits(
        AUTHOR_FIELD_KINDS,
        { fullBio: tipTapBio, shortBio: tipTapBio },
        { fullBio: storedBio, shortBio: storedBio },
      ),
    ).toBe(false);
  });

  it('an empty bio equals an unset (null) bio', () => {
    expect(
      holdsUnsavedEdits(AUTHOR_FIELD_KINDS, { shortBio: EMPTY_DOC }, { shortBio: null }),
    ).toBe(false);
    expect(
      holdsUnsavedEdits(AUTHOR_FIELD_KINDS, { shortBio: storedBio }, { shortBio: null }),
    ).toBe(true);
  });

  it('a bio the schema refuses stays unsaved', () => {
    const headingInShortBio = {
      type: 'doc',
      content: [{ type: 'heading', content: [{ type: 'text', text: 'x' }] }],
    };
    expect(
      holdsUnsavedEdits(
        AUTHOR_FIELD_KINDS,
        { shortBio: headingInShortBio },
        { shortBio: storedBio },
      ),
    ).toBe(true);
  });

  it('a field with no kind compares as-is', () => {
    expect(holdsUnsavedEdits(BOOK_FIELD_KINDS, { extra: '' }, { extra: null })).toBe(
      true,
    );
  });
});
