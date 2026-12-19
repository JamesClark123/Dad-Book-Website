import { describe, expect, it } from 'vitest';
import { escapeHtml, renderBioHtml } from '../render.js';

describe('escapeHtml', () => {
  it('escapes the five HTML metacharacters', () => {
    expect(escapeHtml(`<a href="x">&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;',
    );
  });
});

describe('renderBioHtml (allowlist renderer, research R10)', () => {
  it('renders paragraphs, headings, and lists', () => {
    const html = renderBioHtml('full-bio', {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Early life' }],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'Born in a barn.' }] },
        {
          type: 'orderedList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One' }] }],
            },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Two' }] }],
            },
          ],
        },
      ],
    });
    expect(html).toBe(
      '<h2>Early life</h2><p>Born in a barn.</p><ol><li><p>One</p></li></ol><ul><li><p>Two</p></li></ul>',
    );
  });

  it('renders bold and italic marks', () => {
    const html = renderBioHtml('short-bio', {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'very ', marks: [{ type: 'italic' }] },
            { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
          ],
        },
      ],
    });
    expect(html).toBe('<p><em>very </em><strong>bold</strong></p>');
  });

  it('renders https links with new-tab attributes, same-site and mailto plain', () => {
    const doc = (href: string) => ({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'go', marks: [{ type: 'link', attrs: { href } }] },
          ],
        },
      ],
    });
    expect(renderBioHtml('short-bio', doc('https://example.com'))).toBe(
      '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer">go</a></p>',
    );
    expect(renderBioHtml('short-bio', doc('/#buy'))).toBe(
      '<p><a href="/#buy">go</a></p>',
    );
    expect(renderBioHtml('short-bio', doc('mailto:dad@example.com'))).toBe(
      '<p><a href="mailto:dad@example.com">go</a></p>',
    );
  });

  it('escapes text content — markup in text can never pass through', () => {
    const html = renderBioHtml('short-bio', {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '<script>alert("x")</script>' }],
        },
      ],
    });
    expect(html).toBe('<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>');
  });

  it('escapes attribute values in link hrefs', () => {
    const html = renderBioHtml('short-bio', {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'x',
              marks: [
                {
                  type: 'link',
                  attrs: { href: 'https://example.com/?q="><script>' },
                },
              ],
            },
          ],
        },
      ],
    });
    expect(html).toContain('href="https://example.com/?q=&quot;&gt;&lt;script&gt;"');
  });

  it('nests marks with the first mark outermost', () => {
    const html = renderBioHtml('short-bio', {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'both',
              marks: [{ type: 'bold' }, { type: 'italic' }],
            },
          ],
        },
      ],
    });
    expect(html).toBe('<p><strong><em>both</em></strong></p>');
  });

  it('throws on invalid stored documents instead of rendering them', () => {
    expect(() => renderBioHtml('short-bio', { type: 'doc', content: [] })).toThrowError(
      /invalid/,
    );
    expect(() =>
      renderBioHtml('short-bio', {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'x',
                marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
              },
            ],
          },
        ],
      }),
    ).toThrowError(/invalid/);
  });

  it('renders an empty paragraph as an empty <p>', () => {
    expect(
      renderBioHtml('short-bio', { type: 'doc', content: [{ type: 'paragraph' }] }),
    ).toBe('<p></p>');
  });
});
