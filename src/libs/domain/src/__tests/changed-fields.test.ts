import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  changedFields,
  type FieldKind,
  hashNormalized,
  normalizeAndHash,
  normalizeField,
} from '../changed-fields.js';
import { normalizeBio } from '../rich-text/validate.js';

const TEXT: FieldKind = { kind: 'text' };
const PHOTO: FieldKind = { kind: 'photo-id' };
const RETAILERS: FieldKind = { kind: 'list', keys: ['name', 'url'] };
const SHORT_BIO: FieldKind = { kind: 'rich-text', bio: 'short-bio' };

describe('normalizeField', () => {
  it('text: trims and maps empty to null', () => {
    expect(normalizeField(TEXT, '  hello  ')).toBe('hello');
    expect(normalizeField(TEXT, '')).toBeNull();
    expect(normalizeField(TEXT, '   ')).toBeNull();
    expect(normalizeField(TEXT, null)).toBeNull();
    expect(normalizeField(TEXT, undefined)).toBeNull();
  });

  it("text: a native post's CRLF / lone CR line breaks become LF", () => {
    expect(normalizeField(TEXT, 'Line one.\r\nLine two.\rLine three.')).toBe(
      'Line one.\nLine two.\nLine three.',
    );
    expect(normalizeField(TEXT, '\r\n')).toBeNull();
    expect(normalizeField({ kind: 'email' }, 'A@B.test\r\n')).toBe('a@b.test');
    expect(normalizeField(RETAILERS, [{ name: 'A\r\nB', url: 'u' }])).toEqual([
      { name: 'A\nB', url: 'u' },
    ]);
  });

  it('photo-id: trims and maps empty to null', () => {
    expect(normalizeField(PHOTO, ' c0ffee00-0000-4000-8000-000000000001 ')).toBe(
      'c0ffee00-0000-4000-8000-000000000001',
    );
    expect(normalizeField(PHOTO, '')).toBeNull();
  });

  it('list: fixed key order, trimmed strings, empty rows dropped', () => {
    expect(
      normalizeField(RETAILERS, [
        { url: ' https://a.test ', name: ' Amazon ' }, // submitted key order differs
        { name: '', url: '  ' }, // all-empty row dropped
        { name: 'B&N' }, // missing key → null
      ]),
    ).toEqual([
      { name: 'Amazon', url: 'https://a.test' },
      { name: 'B&N', url: null },
    ]);
    expect(normalizeField(RETAILERS, null)).toEqual([]);
    expect(normalizeField(RETAILERS, [])).toEqual([]);
  });

  it('list: refuses non-arrays loudly', () => {
    expect(() => normalizeField(RETAILERS, 'nope')).toThrowError(/arrays/);
  });

  it('rich text: re-serializes through the schema; null stays null', () => {
    expect(normalizeField(SHORT_BIO, null)).toBeNull();
    const sparse = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }],
    };
    const normalized = normalizeBio('short-bio', sparse);
    expect(normalized.ok).toBe(true);
    if (normalized.ok) {
      expect(normalizeField(SHORT_BIO, sparse)).toEqual(normalized.json);
    }
  });

  it('rich text: throws on structurally invalid documents (validate first)', () => {
    expect(() => normalizeField(SHORT_BIO, { type: 'doc', content: [] })).toThrowError(
      /validate before diffing/,
    );
  });
});

describe('canonical hashing', () => {
  it('canonicalJson sorts object keys recursively, arrays keep order', () => {
    expect(canonicalJson([{ b: 1, a: { d: 2, c: 3 } }])).toBe(
      '[{"a":{"c":3,"d":2},"b":1}]',
    );
  });

  it('hashNormalized ignores key order and distinguishes values', () => {
    expect(hashNormalized({ a: 1, b: 2 })).toBe(hashNormalized({ b: 2, a: 1 }));
    expect(hashNormalized('x')).not.toBe(hashNormalized('y'));
    expect(hashNormalized(null)).toMatch(/^[0-9a-f]{64}$/);
  });
});

/**
 * Simulated form round trip (research R15): `fromRecord` is the loader's
 * read of the DB value; `render` is what the form puts in the DOM; and
 * `fromFormData` is the action's parse of a full-form post of that DOM.
 */
const renderText = (value: unknown): string => (value === null ? '' : String(value));
const renderList = (
  keys: readonly string[],
  value: readonly Record<string, string | null>[],
): Record<string, string>[] =>
  value.map((row) => Object.fromEntries(keys.map((key) => [key, row[key] ?? ''])));

describe('round-trip property per field kind (research R15)', () => {
  it('a NULL optional text field survives render → post → normalize', () => {
    const stored = null; // subtitle unset
    const posted = renderText(normalizeField(TEXT, stored)); // '' in the form
    expect(normalizeField(TEXT, posted)).toEqual(normalizeField(TEXT, stored));
  });

  it('an empty list survives the round trip', () => {
    const stored: Record<string, string | null>[] = [];
    const normalizedStored = normalizeField(RETAILERS, stored);
    const posted = renderList(
      ['name', 'url'],
      normalizedStored as Record<string, string | null>[],
    );
    expect(normalizeField(RETAILERS, posted)).toEqual(normalizedStored);
  });

  it('a multi-line text field posted natively (CRLF) round-trips to the stored LF', () => {
    const stored = 'Line one.\nLine two.';
    // HTML form encoding turns the textarea's LF into CRLF on a native post.
    const posted = renderText(normalizeField(TEXT, stored)).replace(/\n/g, '\r\n');
    expect(normalizeAndHash(TEXT, posted)).toEqual(normalizeAndHash(TEXT, stored));
  });

  it('a populated list survives the round trip', () => {
    const stored = [
      { name: 'Amazon', url: 'https://amazon.test/book' },
      { name: 'Bookshop', url: 'https://bookshop.test/book' },
    ];
    const normalizedStored = normalizeField(RETAILERS, stored);
    const posted = renderList(
      ['name', 'url'],
      normalizedStored as Record<string, string | null>[],
    );
    expect(normalizeField(RETAILERS, posted)).toEqual(normalizedStored);
  });

  it('a TipTap bio whose stored JSON lacks default attributes round-trips', () => {
    // Stored years ago without the heading's level attr…
    const stored = {
      type: 'doc',
      content: [
        { type: 'heading', content: [{ type: 'text', text: 'Life' }] },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'link',
              marks: [{ type: 'link', attrs: { href: 'https://e.test' } }],
            },
          ],
        },
      ],
    };
    const FULL: FieldKind = { kind: 'rich-text', bio: 'full-bio' };
    const loaded = normalizeField(FULL, stored);
    // …rendered into TipTap, whose getJSON() fills defaults and adds its own
    // link attrs (target/rel), then posted back:
    const tipTapOutput = JSON.parse(JSON.stringify(loaded)) as {
      content: Array<{
        content?: Array<{
          marks?: Array<{ type: string; attrs: Record<string, unknown> }>;
        }>;
      }>;
    };
    for (const node of tipTapOutput.content) {
      for (const child of node.content ?? []) {
        for (const mark of child.marks ?? []) {
          if (mark.type === 'link') {
            mark.attrs = { ...mark.attrs, target: '_blank', rel: 'noopener' };
          }
        }
      }
    }
    expect(normalizeField(FULL, tipTapOutput)).toEqual(loaded);
  });
});

describe('changedFields (FR-013b)', () => {
  const loaderRecord = {
    title: 'The Book',
    subtitle: null,
    retailer_links: [{ name: 'Amazon', url: 'https://amazon.test/book' }],
  };

  const origHashes = {
    title: normalizeAndHash(TEXT, loaderRecord.title).hash,
    subtitle: normalizeAndHash(TEXT, loaderRecord.subtitle).hash,
    retailer_links: normalizeAndHash(RETAILERS, loaderRecord.retailer_links).hash,
  };

  it('an unchanged full-form post writes nothing', () => {
    // The browser posts every field: title text, '' for the NULL subtitle,
    // and the rendered list rows.
    const changed = changedFields(
      {
        title: { kind: TEXT, value: 'The Book' },
        subtitle: { kind: TEXT, value: '' },
        retailer_links: {
          kind: RETAILERS,
          value: renderList(
            ['name', 'url'],
            normalizeField(RETAILERS, loaderRecord.retailer_links) as Record<
              string,
              string | null
            >[],
          ),
        },
      },
      origHashes,
    );
    expect(changed).toEqual({});
  });

  it("a stale tab's untouched field isn't written over a newer save", () => {
    // Another admin has since set the title to 'Newer Title' in the DB; this
    // tab's orig_title still hashes 'The Book' and its input still shows
    // 'The Book'. It edits only the subtitle, so only the subtitle is written.
    const changed = changedFields(
      {
        title: { kind: TEXT, value: 'The Book' },
        subtitle: { kind: TEXT, value: 'A subtitle at last' },
      },
      origHashes,
    );
    expect(Object.keys(changed)).toEqual(['subtitle']);
    expect(changed.subtitle?.value).toBe('A subtitle at last');
    expect(changed.subtitle?.hash).toBe(hashNormalized('A subtitle at last'));
  });

  it('returns the normalized value and its hash for each changed field', () => {
    const changed = changedFields(
      { title: { kind: TEXT, value: '  Retitled  ' } },
      origHashes,
    );
    expect(changed.title).toEqual({
      value: 'Retitled',
      hash: hashNormalized('Retitled'),
    });
  });

  it('an untouched multi-line value posted with CRLF is not a change', () => {
    const blurbHash = normalizeAndHash(TEXT, 'Line one.\nLine two.').hash;
    const changed = changedFields(
      { blurb: { kind: TEXT, value: 'Line one.\r\nLine two.' } },
      { blurb: blurbHash },
    );
    expect(changed).toEqual({});
  });

  it('a field submitted without its orig hash counts as changed', () => {
    const changed = changedFields({ brand_new: { kind: TEXT, value: 'x' } }, origHashes);
    expect(Object.keys(changed)).toEqual(['brand_new']);
  });

  it('clearing a text field is a change', () => {
    const changed = changedFields({ title: { kind: TEXT, value: '' } }, origHashes);
    expect(changed.title).toEqual({ value: null, hash: hashNormalized(null) });
  });
});
