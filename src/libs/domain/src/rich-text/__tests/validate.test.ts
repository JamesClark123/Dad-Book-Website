import { describe, expect, it } from 'vitest';
import { isEmptyBio, normalizeBio, parseBio } from '../validate.js';

const paragraph = (text: string, marks?: unknown[]) => ({
  type: 'paragraph',
  content: text === '' ? [] : [{ type: 'text', text, ...(marks ? { marks } : {}) }],
});

const shortDoc = (text: string, marks?: unknown[]) => ({
  type: 'doc',
  content: [paragraph(text, marks)],
});

describe('parseBio: structure', () => {
  it('accepts a one-paragraph short bio with bold/italic/link marks', () => {
    const result = parseBio(
      'short-bio',
      shortDoc('Dad writes books.', [
        { type: 'bold' },
        { type: 'link', attrs: { href: 'https://example.com' } },
      ]),
    );
    expect(result.ok).toBe(true);
  });

  it('refuses a short bio with two paragraphs', () => {
    const result = parseBio('short-bio', {
      type: 'doc',
      content: [paragraph('one'), paragraph('two')],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('single paragraph');
    }
  });

  it('refuses unknown node types', () => {
    const result = parseBio('full-bio', {
      type: 'doc',
      content: [{ type: 'image', attrs: { src: 'https://x.test/a.png' } }],
    });
    expect(result.ok).toBe(false);
  });

  it('refuses unknown mark types', () => {
    const result = parseBio('short-bio', shortDoc('x', [{ type: 'underline' }]));
    expect(result.ok).toBe(false);
  });

  it('refuses a heading in the short bio but accepts it in the full bio', () => {
    const headingDoc = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Life' }],
        },
        paragraph('body'),
      ],
    };
    expect(parseBio('short-bio', headingDoc).ok).toBe(false);
    expect(parseBio('full-bio', headingDoc).ok).toBe(true);
  });

  it('accepts lists in the full bio', () => {
    const result = parseBio('full-bio', {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [paragraph('first')] },
            { type: 'listItem', content: [paragraph('second')] },
          ],
        },
      ],
    });
    expect(result.ok).toBe(true);
  });

  it('refuses heading levels outside 2–3', () => {
    const result = parseBio('full-bio', {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'H' }] },
      ],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('level 2 or 3');
    }
  });

  it('refuses non-document JSON', () => {
    expect(parseBio('short-bio', 'just a string').ok).toBe(false);
    expect(parseBio('short-bio', { type: 'paragraph' }).ok).toBe(false);
  });
});

describe('parseBio: link safety (FR-017a)', () => {
  it.each(['https://example.com', 'mailto:dad@example.com', '/', '/about', '/#buy'])(
    'accepts link href %s',
    (href) => {
      expect(
        parseBio('short-bio', shortDoc('x', [{ type: 'link', attrs: { href } }])).ok,
      ).toBe(true);
    },
  );

  it.each([
    ['http://example.com', 'https://'],
    ['javascript:alert(1)', 'https://'],
    ['//evil.com', '/#buy'],
    ['/admin', '/#buy'],
    ['mailto:a@b.co?bcc=x@y.co', 'parameters'],
  ])('refuses link href %s (message mentions %s)', (href, fragment) => {
    const result = parseBio(
      'short-bio',
      shortDoc('x', [{ type: 'link', attrs: { href } }]),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain(fragment);
    }
  });
});

describe('normalizeBio (FR-013b, research R15)', () => {
  it('fills default attributes: a heading without attrs becomes level 2', () => {
    const result = normalizeBio('full-bio', {
      type: 'doc',
      content: [{ type: 'heading', content: [{ type: 'text', text: 'T' }] }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const heading = (result.json.content as Array<Record<string, unknown>>)[0];
      expect(heading?.attrs).toEqual({ level: 2 });
    }
  });

  it("drops link attributes the schema doesn't declare (TipTap target/rel/class)", () => {
    const result = normalizeBio(
      'short-bio',
      shortDoc('x', [
        {
          type: 'link',
          attrs: {
            href: 'https://example.com',
            target: '_blank',
            rel: 'noopener noreferrer nofollow',
            class: null,
          },
        },
      ]),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const firstParagraph =
        (result.json.content as Array<Record<string, unknown>>)[0] ?? {};
      const text = ((firstParagraph.content ?? []) as Array<Record<string, unknown>>)[0];
      expect(text?.marks).toEqual([
        { type: 'link', attrs: { href: 'https://example.com' } },
      ]);
    }
  });

  it('is idempotent', () => {
    const once = normalizeBio('short-bio', shortDoc('hello'));
    expect(once.ok).toBe(true);
    if (once.ok) {
      const twice = normalizeBio('short-bio', once.json);
      expect(twice).toEqual(once);
    }
  });

  it('propagates refusals', () => {
    expect(normalizeBio('short-bio', { type: 'doc', content: [] }).ok).toBe(false);
  });
});

describe('isEmptyBio (FR-011d whitespace-empty)', () => {
  it('empty and whitespace-only documents are empty', () => {
    expect(isEmptyBio('short-bio', shortDoc(''))).toBe(true);
    expect(isEmptyBio('short-bio', shortDoc('   '))).toBe(true);
  });

  it('documents with text are not empty', () => {
    expect(isEmptyBio('short-bio', shortDoc('words'))).toBe(false);
  });

  it('null, undefined, and invalid JSON count as empty', () => {
    expect(isEmptyBio('short-bio', null)).toBe(true);
    expect(isEmptyBio('short-bio', undefined)).toBe(true);
    expect(isEmptyBio('short-bio', { nonsense: true })).toBe(true);
  });
});
