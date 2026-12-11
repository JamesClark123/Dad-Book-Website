/**
 * The edit-form wire format end to end (research R15): what the rendered
 * form and the JavaScript save post (`encodeEditForm`) parses back to the
 * loaded values; list cells, shape errors as field errors, and the
 * validators added for review findings (photo ids, About photos, contact
 * email).
 */

import { describe, expect, it } from 'vitest';
import { encodeEditForm } from '../../utils/edit-form-encoding.js';
import {
  PHOTO_UNAVAILABLE_MESSAGE,
  parseSubmission,
  snapshotFromRecord,
  UNREADABLE_FIELD_MESSAGE,
} from '../edit-forms.js';
import { AUTHOR_FORM, BOOK_FORM, SITE_FORM } from '../form-specs.js';

const PHOTO_A = '3f1c9a2e-0000-4000-8000-00000000000a';
const PHOTO_B = '3f1c9a2e-0000-4000-8000-00000000000b';
const EMPTY_BIO = { type: 'doc', content: [{ type: 'paragraph' }] };

const book = snapshotFromRecord(BOOK_FORM, {
  title: 'T',
  subtitle: null,
  blurb: 'B',
  coverPhotoId: PHOTO_A,
  retailerLinks: [
    { name: 'Bookshop', url: 'https://shop.example' },
    { name: 'Library', url: 'https://library.example' },
  ],
});

const author = snapshotFromRecord(AUTHOR_FORM, {
  name: 'Jane',
  shortBio: EMPTY_BIO,
  fullBio: EMPTY_BIO,
  headshotPhotoId: null,
  aboutPhotos: [{ photoId: PHOTO_A, caption: 'At sea' }],
});

const siteRow = {
  logoPhotoId: null,
  copyrightLine: null,
  contactEmail: 'Jane@Example.com',
  socialLinks: [],
  newsletterUrl: null,
  homeTitle: null,
  homeShareDescription: null,
  homeSharePhotoId: null,
  aboutTitle: null,
  aboutShareDescription: null,
  aboutSharePhotoId: null,
  siteIconPhotoId: null,
};

describe('the encoded form round-trips (an untouched form writes nothing)', () => {
  it.each([
    ['book', BOOK_FORM, book],
    ['author', AUTHOR_FORM, author],
    ['site', SITE_FORM, snapshotFromRecord(SITE_FORM, siteRow)],
  ] as const)('%s', (_name, spec, snapshot) => {
    const parsed = parseSubmission(
      spec,
      encodeEditForm(snapshot.values, snapshot.origHashes),
    );
    expect(parsed.errors).toEqual({});
    expect(parsed.fields).toEqual({});
  });
});

describe('list cells (`field_<name>.<index>.<key>`)', () => {
  it('a changed cell writes the list; an emptied row is dropped', () => {
    const form = encodeEditForm(book.values, book.origHashes);
    form.set('field_retailerLinks.0.name', 'Bookshop.org');
    form.set('field_retailerLinks.1.name', '');
    form.set('field_retailerLinks.1.url', '');
    const parsed = parseSubmission(BOOK_FORM, form);
    expect(parsed.fields).toEqual({
      retailerLinks: [{ name: 'Bookshop.org', url: 'https://shop.example' }],
    });
  });

  it('the marker with no cells clears the list', () => {
    const form = new FormData();
    form.set('field_retailerLinks', '');
    form.set('orig_retailerLinks', book.origHashes.retailerLinks as string);
    expect(parseSubmission(BOOK_FORM, form).fields).toEqual({ retailerLinks: [] });
  });

  it('rows are ordered by index; malformed cell names are ignored', () => {
    const form = new FormData();
    form.set('field_retailerLinks', '');
    form.set('field_retailerLinks.10.name', 'Second');
    form.set('field_retailerLinks.10.url', 'https://b.example');
    form.set('field_retailerLinks.2.name', 'First');
    form.set('field_retailerLinks.2.url', 'https://a.example');
    form.set('field_retailerLinks.x.name', 'ignored');
    form.set('field_retailerLinks.99999.name', 'ignored');
    form.set('field_retailerLinks.3', 'ignored');
    form.set('field_retailerLinks.3.name.extra', 'ignored');
    const parsed = parseSubmission(BOOK_FORM, form);
    expect(parsed.fields.retailerLinks).toEqual([
      { name: 'First', url: 'https://a.example' },
      { name: 'Second', url: 'https://b.example' },
    ]);
  });

  it('a list posted as JSON that is not an array is unreadable', () => {
    const form = new FormData();
    form.set('field_retailerLinks', '{"name":"x"}');
    expect(parseSubmission(BOOK_FORM, form).errors).toEqual({
      retailerLinks: UNREADABLE_FIELD_MESSAGE,
    });
  });
});

describe('shape problems are field errors, never thrown', () => {
  it('a photo id that is not a UUID: "no longer available", nothing saved', () => {
    const form = encodeEditForm(book.values, book.origHashes);
    form.set('field_coverPhotoId', 'not-a-uuid');
    form.set('field_title', 'Changed too');
    const parsed = parseSubmission(BOOK_FORM, form);
    expect(parsed.errors).toEqual({ coverPhotoId: PHOTO_UNAVAILABLE_MESSAGE });
    expect(parsed.fields).toEqual({});
  });

  it('a bio link the server refuses is reported under that bio with its message', () => {
    const form = encodeEditForm(author.values, author.origHashes);
    form.set(
      'field_fullBio',
      JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'site',
                marks: [{ type: 'link', attrs: { href: 'http://insecure.example' } }],
              },
            ],
          },
        ],
      }),
    );
    const parsed = parseSubmission(AUTHOR_FORM, form);
    expect(parsed.errors).toEqual({
      fullBio: 'http:// links are not allowed — use https:// instead.',
    });
  });

  it('unreadable bio JSON is a field error; an empty bio field reads as null', () => {
    const unreadable = new FormData();
    unreadable.set('field_shortBio', '{nope');
    expect(parseSubmission(AUTHOR_FORM, unreadable).errors).toEqual({
      shortBio: UNREADABLE_FIELD_MESSAGE,
    });
    const empty = new FormData();
    empty.set('field_shortBio', '');
    expect(parseSubmission(AUTHOR_FORM, empty).fields).toEqual({ shortBio: null });
  });
});

describe('a refusal echoes the readable submitted fields with their hashes', () => {
  it('values as submitted, refused fields left out', () => {
    const form = encodeEditForm(book.values, book.origHashes);
    form.set('field_title', 'Typed title');
    form.set('field_coverPhotoId', 'bogus');
    const parsed = parseSubmission(BOOK_FORM, form);
    expect(parsed.submitted.values.title).toBe('Typed title');
    expect(parsed.submitted.origHashes.title).toBe(book.origHashes.title);
    expect(parsed.submitted.values).not.toHaveProperty('coverPhotoId');
    expect(parsed.submitted.origHashes).not.toHaveProperty('coverPhotoId');
  });
});

describe('About photos (form-specs)', () => {
  const withPhotos = (rows: readonly Record<string, string | null>[]) => {
    const form = encodeEditForm(
      { ...author.values, aboutPhotos: rows },
      author.origHashes,
    );
    return parseSubmission(AUTHOR_FORM, form);
  };

  it('refuses the same photo twice', () => {
    expect(
      withPhotos([
        { photoId: PHOTO_A, caption: null },
        { photoId: PHOTO_A, caption: 'again' },
      ]).errors.aboutPhotos,
    ).toContain('twice');
  });

  it('refuses the same photo twice when the ids differ only in case', () => {
    expect(
      withPhotos([
        { photoId: PHOTO_A, caption: null },
        { photoId: PHOTO_A.toUpperCase(), caption: 'again' },
      ]).errors.aboutPhotos,
    ).toContain('twice');
  });

  it('refuses a row whose photo id is not a UUID', () => {
    expect(withPhotos([{ photoId: 'p1', caption: null }]).errors.aboutPhotos).toContain(
      'no longer available',
    );
  });

  it('accepts distinct photos', () => {
    const parsed = withPhotos([
      { photoId: PHOTO_A, caption: null },
      { photoId: PHOTO_B, caption: null },
    ]);
    expect(parsed.errors).toEqual({});
    expect(Object.keys(parsed.fields)).toEqual(['aboutPhotos']);
  });
});

describe('the contact email (form-specs; data-model.md)', () => {
  const site = snapshotFromRecord(SITE_FORM, siteRow);
  const withEmail = (email: string) => {
    const form = encodeEditForm({ ...site.values, contactEmail: email }, site.origHashes);
    return parseSubmission(SITE_FORM, form);
  };

  it('loads and stores lower-cased; a case-only edit writes nothing', () => {
    expect(site.values.contactEmail).toBe('jane@example.com');
    expect(withEmail('JANE@example.COM').fields).toEqual({});
    expect(withEmail(' New@Example.com ').fields).toEqual({
      contactEmail: 'new@example.com',
    });
  });

  it.each(['jane@example.com?subject=hi', 'a@b.co,c@d.co', 'a@b.co&body=x'])(
    'refuses %j — it would put parameters into the footer mailto: link',
    (email) => {
      expect(withEmail(email).errors.contactEmail).toContain('just one email address');
    },
  );
});
