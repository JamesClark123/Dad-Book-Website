import { describe, expect, it } from 'vitest';
import { parseSubmission, snapshotFromRecord } from '../edit-forms.js';
import { AUTHOR_FORM, BOOK_FORM, SITE_FORM } from '../form-specs.js';

const EMPTY_BIO = { type: 'doc', content: [{ type: 'paragraph' }] };
const PHOTO_A = '3f1c9a2e-0000-4000-8000-00000000000a';

const bookRow = {
  title: 'The Lighthouse Letters',
  subtitle: null,
  blurb: 'Letters from a keeper.',
  coverPhotoId: null,
  retailerLinks: [{ name: 'Bookshop', url: 'https://shop.example' }],
};

/** The loader snapshot's hashes round-trip through an untouched submission. */
const formFrom = (
  values: Record<string, unknown>,
  origHashes: Record<string, string>,
): FormData => {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) {
    form.set(
      `field_${name}`,
      value !== null && typeof value === 'object'
        ? JSON.stringify(value)
        : value === null
          ? ''
          : String(value),
    );
  }
  for (const [name, hash] of Object.entries(origHashes)) {
    form.set(`orig_${name}`, hash);
  }
  return form;
};

describe('the edit-form engine (FR-013b; research R15)', () => {
  it('a structured field posted empty normalizes to the empty list', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, {
      ...bookRow,
      retailerLinks: [],
    });
    const form = formFrom(snapshot.values, snapshot.origHashes);
    form.set('field_retailerLinks', '');
    const parsed = parseSubmission(BOOK_FORM, form);
    expect(parsed.fields).toEqual({});
  });

  it('a field absent from the form is skipped, never cleared', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, bookRow);
    const form = formFrom(snapshot.values, snapshot.origHashes);
    form.delete('field_title');
    form.delete('orig_title');
    const parsed = parseSubmission(BOOK_FORM, form);
    expect(parsed.errors).toEqual({});
    expect(parsed.fields).toEqual({});
    // Even with no orig hashes at all, only what was posted is written.
    const partial = new FormData();
    partial.set('field_subtitle', 'Only this');
    expect(parseSubmission(BOOK_FORM, partial).fields).toEqual({ subtitle: 'Only this' });
  });

  it('an explicitly submitted empty value clears', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, bookRow);
    const form = formFrom(snapshot.values, snapshot.origHashes);
    form.set('field_title', '');
    expect(parseSubmission(BOOK_FORM, form).fields).toEqual({ title: null });
  });

  it('a full form posted unchanged writes NOTHING — NULL subtitle, list, and bio included', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, bookRow);
    const parsed = parseSubmission(
      BOOK_FORM,
      formFrom(snapshot.values, snapshot.origHashes),
    );
    expect(parsed.errors).toEqual({});
    expect(parsed.fields).toEqual({});
    expect(parsed.savedHashes).toEqual({});

    const authorSnapshot = snapshotFromRecord(AUTHOR_FORM, {
      name: 'Jane',
      shortBio: EMPTY_BIO,
      fullBio: EMPTY_BIO,
      headshotPhotoId: null,
      aboutPhotos: [],
    });
    const authorParsed = parseSubmission(
      AUTHOR_FORM,
      formFrom(authorSnapshot.values, authorSnapshot.origHashes),
    );
    expect(authorParsed.fields).toEqual({});
  });

  it('writes exactly the changed field and returns its hash', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, bookRow);
    const values = { ...snapshot.values, subtitle: 'A novel' };
    const parsed = parseSubmission(BOOK_FORM, formFrom(values, snapshot.origHashes));
    expect(Object.keys(parsed.fields)).toEqual(['subtitle']);
    expect(parsed.fields.subtitle).toBe('A novel');
    expect(Object.keys(parsed.savedHashes)).toEqual(['subtitle']);
  });

  it('normalizes both sides identically: whitespace text and empty list rows', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, bookRow);
    const values = {
      ...snapshot.values,
      subtitle: '   ', // whitespace-only === the loaded NULL
      retailerLinks: [
        { name: 'Bookshop', url: 'https://shop.example' },
        { name: null, url: null }, // an empty row the UI left behind
      ],
    };
    const parsed = parseSubmission(BOOK_FORM, formFrom(values, snapshot.origHashes));
    expect(parsed.fields).toEqual({});
  });

  it('a native post of an untouched multi-line blurb (CRLF) writes nothing', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, {
      ...bookRow,
      blurb: 'Line one.\nLine two.',
    });
    const form = formFrom(snapshot.values, snapshot.origHashes);
    form.set('field_blurb', 'Line one.\r\nLine two.');
    const parsed = parseSubmission(BOOK_FORM, form);
    expect(parsed.errors).toEqual({});
    expect(parsed.fields).toEqual({});
  });

  it('an edited multi-line blurb posted natively is stored with LF', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, bookRow);
    const form = formFrom(snapshot.values, snapshot.origHashes);
    form.set('field_blurb', 'Line one.\r\nLine two.\r\n');
    expect(parseSubmission(BOOK_FORM, form).fields).toEqual({
      blurb: 'Line one.\nLine two.',
    });
  });

  it('a field submitted without its orig hash counts as changed', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, bookRow);
    const form = formFrom(snapshot.values, snapshot.origHashes);
    form.delete('orig_title');
    const parsed = parseSubmission(BOOK_FORM, form);
    expect(Object.keys(parsed.fields)).toEqual(['title']);
  });

  it('validation refusals save NOTHING at all (FR-017, FR-013a)', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, bookRow);
    const values = {
      ...snapshot.values,
      subtitle: 'A novel', // a valid change…
      retailerLinks: [{ name: 'Shop', url: 'http://insecure.example' }], // …and an invalid one
    };
    const parsed = parseSubmission(BOOK_FORM, formFrom(values, snapshot.origHashes));
    expect(parsed.errors.retailerLinks).toContain('https');
    expect(parsed.fields).toEqual({});
    expect(parsed.savedHashes).toEqual({});
  });

  it('refuses duplicate retailer URLs and nameless rows with field messages', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, bookRow);
    const duplicate = parseSubmission(
      BOOK_FORM,
      formFrom(
        {
          ...snapshot.values,
          retailerLinks: [
            { name: 'A', url: 'https://shop.example' },
            { name: 'B', url: 'https://shop.example' },
          ],
        },
        snapshot.origHashes,
      ),
    );
    expect(duplicate.errors.retailerLinks).toContain('same address');
    const nameless = parseSubmission(
      BOOK_FORM,
      formFrom(
        { ...snapshot.values, retailerLinks: [{ name: null, url: 'https://x.example' }] },
        snapshot.origHashes,
      ),
    );
    expect(nameless.errors.retailerLinks).toContain('name');
  });

  it('site validators: email, newsletter URL, platform set, one per platform', () => {
    const row = {
      logoPhotoId: null,
      copyrightLine: null,
      contactEmail: null,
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
    const snapshot = snapshotFromRecord(SITE_FORM, row);
    const bad = parseSubmission(
      SITE_FORM,
      formFrom(
        {
          ...snapshot.values,
          contactEmail: 'not-an-email',
          newsletterUrl: 'ftp://nope',
          socialLinks: [{ platform: 'myspace', url: 'https://x.example' }],
        },
        snapshot.origHashes,
      ),
    );
    expect(bad.errors.contactEmail).toBeDefined();
    expect(bad.errors.newsletterUrl).toBeDefined();
    expect(bad.errors.socialLinks).toContain('platform');
    const twice = parseSubmission(
      SITE_FORM,
      formFrom(
        {
          ...snapshot.values,
          socialLinks: [
            { platform: 'instagram', url: 'https://a.example' },
            { platform: 'instagram', url: 'https://b.example' },
          ],
        },
        snapshot.origHashes,
      ),
    );
    expect(twice.errors.socialLinks).toContain('one link per platform');
  });

  it('unreadable structured JSON is a field error, not a crash', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, bookRow);
    const form = formFrom(snapshot.values, snapshot.origHashes);
    form.set('field_retailerLinks', '{not json');
    const parsed = parseSubmission(BOOK_FORM, form);
    expect(parsed.errors.retailerLinks).toContain('unreadable');
    expect(parsed.fields).toEqual({});
  });

  it('an invalid rich-text document is a field error under that bio, with nothing saved', () => {
    const snapshot = snapshotFromRecord(AUTHOR_FORM, {
      name: 'Jane',
      shortBio: EMPTY_BIO,
      fullBio: EMPTY_BIO,
      headshotPhotoId: null,
      aboutPhotos: [],
    });
    const form = formFrom(snapshot.values, snapshot.origHashes);
    form.set(
      'field_shortBio',
      JSON.stringify({ type: 'doc', content: [{ type: 'bomb' }] }),
    );
    const parsed = parseSubmission(AUTHOR_FORM, form);
    expect(parsed.errors).toEqual({
      shortBio:
        'The short bio must be a single paragraph of text, with bold, italics, and links only.',
    });
    expect(parsed.fields).toEqual({});
  });

  it('about photos need a photo per row', () => {
    const snapshot = snapshotFromRecord(AUTHOR_FORM, {
      name: 'Jane',
      shortBio: EMPTY_BIO,
      fullBio: EMPTY_BIO,
      headshotPhotoId: null,
      aboutPhotos: [],
    });
    const parsed = parseSubmission(
      AUTHOR_FORM,
      formFrom(
        { ...snapshot.values, aboutPhotos: [{ photoId: null, caption: 'x' }] },
        snapshot.origHashes,
      ),
    );
    expect(parsed.errors.aboutPhotos).toContain('photo');
  });
});

describe('site/author validators accept valid values', () => {
  it('valid email, newsletter URL, platforms, and photo rows pass', () => {
    const row = {
      logoPhotoId: null,
      copyrightLine: null,
      contactEmail: null,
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
    const snapshot = snapshotFromRecord(SITE_FORM, row);
    const parsed = parseSubmission(
      SITE_FORM,
      formFrom(
        {
          ...snapshot.values,
          contactEmail: 'jane@example.com',
          newsletterUrl: 'https://news.example',
          socialLinks: [
            { platform: 'instagram', url: 'https://a.example' },
            { platform: 'youtube', url: 'https://b.example' },
          ],
        },
        snapshot.origHashes,
      ),
    );
    expect(parsed.errors).toEqual({});
    expect(Object.keys(parsed.fields).sort()).toEqual([
      'contactEmail',
      'newsletterUrl',
      'socialLinks',
    ]);
    const social = parseSubmission(
      SITE_FORM,
      formFrom(
        {
          ...snapshot.values,
          socialLinks: [{ platform: 'instagram', url: 'http://insecure.example' }],
        },
        snapshot.origHashes,
      ),
    );
    expect(social.errors.socialLinks).toContain('instagram');
  });

  it('valid about-photo rows and retailer rows pass their validators', () => {
    const EMPTY = { type: 'doc', content: [{ type: 'paragraph' }] };
    const snapshot = snapshotFromRecord(AUTHOR_FORM, {
      name: 'Jane',
      shortBio: EMPTY,
      fullBio: EMPTY,
      headshotPhotoId: null,
      aboutPhotos: [],
    });
    const parsed = parseSubmission(
      AUTHOR_FORM,
      formFrom(
        {
          ...snapshot.values,
          aboutPhotos: [{ photoId: PHOTO_A, caption: null }],
        },
        snapshot.origHashes,
      ),
    );
    expect(parsed.errors).toEqual({});
    expect(Object.keys(parsed.fields)).toEqual(['aboutPhotos']);
  });
});

describe('clearing optional validated fields', () => {
  it('clearing contact email / newsletter to null passes their validators', () => {
    const row = {
      logoPhotoId: null,
      copyrightLine: null,
      contactEmail: 'jane@example.com',
      socialLinks: [],
      newsletterUrl: 'https://news.example',
      homeTitle: null,
      homeShareDescription: null,
      homeSharePhotoId: null,
      aboutTitle: null,
      aboutShareDescription: null,
      aboutSharePhotoId: null,
      siteIconPhotoId: null,
    };
    const snapshot = snapshotFromRecord(SITE_FORM, row);
    const parsed = parseSubmission(
      SITE_FORM,
      formFrom(
        { ...snapshot.values, contactEmail: null, newsletterUrl: null },
        snapshot.origHashes,
      ),
    );
    expect(parsed.errors).toEqual({});
    expect(parsed.fields).toEqual({ contactEmail: null, newsletterUrl: null });
  });
});

describe('a valid retailer-list change saves', () => {
  it('passes validation and lands in fields', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, bookRow);
    const parsed = parseSubmission(
      BOOK_FORM,
      formFrom(
        {
          ...snapshot.values,
          retailerLinks: [
            { name: 'Bookshop', url: 'https://shop.example' },
            { name: 'Amazon', url: 'https://amazon.example' },
          ],
        },
        snapshot.origHashes,
      ),
    );
    expect(parsed.errors).toEqual({});
    expect(Object.keys(parsed.fields)).toEqual(['retailerLinks']);
  });
});

describe('null list cells hit the validators’ null branches', () => {
  it('a retailer row with a null url is refused', () => {
    const snapshot = snapshotFromRecord(BOOK_FORM, bookRow);
    const parsed = parseSubmission(
      BOOK_FORM,
      formFrom(
        { ...snapshot.values, retailerLinks: [{ name: 'Shop', url: null }] },
        snapshot.origHashes,
      ),
    );
    expect(parsed.errors.retailerLinks).toBeDefined();
  });

  it('a social row with a null url is refused', () => {
    const row = {
      logoPhotoId: null,
      copyrightLine: null,
      contactEmail: null,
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
    const snapshot = snapshotFromRecord(SITE_FORM, row);
    const parsed = parseSubmission(
      SITE_FORM,
      formFrom(
        { ...snapshot.values, socialLinks: [{ platform: 'instagram', url: null }] },
        snapshot.origHashes,
      ),
    );
    expect(parsed.errors.socialLinks).toBeDefined();
  });
});
