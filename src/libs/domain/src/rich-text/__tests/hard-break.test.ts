import { describe, expect, it } from 'vitest';
import { renderBioHtml } from '../render.js';
import { isEmptyBio, normalizeBio, parseBio } from '../validate.js';

/** What TipTap's Shift+Enter (and a pasted single line break) produces. */
const withBreak = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Line one' },
        { type: 'hardBreak' },
        { type: 'text', marks: [{ type: 'bold' }], text: 'Line two' },
      ],
    },
  ],
};

describe('hard breaks in both bios (research R10)', () => {
  it.each(['short-bio', 'full-bio'] as const)('%s accepts a hardBreak', (kind) => {
    expect(parseBio(kind, withBreak).ok).toBe(true);
  });

  it('a hardBreak carrying a mark (TipTap keepMarks) still parses', () => {
    const marked = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'a' },
            { type: 'hardBreak', marks: [{ type: 'bold' }] },
          ],
        },
      ],
    };
    expect(normalizeBio('short-bio', marked).ok).toBe(true);
  });

  it('renders as <br>', () => {
    expect(renderBioHtml('short-bio', withBreak)).toBe(
      '<p>Line one<br><strong>Line two</strong></p>',
    );
  });

  it('counts as a newline in the text content, and alone is still empty', () => {
    const parsed = parseBio('full-bio', withBreak);
    expect(parsed.ok && parsed.doc.textContent).toBe('Line one\nLine two');
    expect(
      isEmptyBio('short-bio', {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'hardBreak' }] }],
      }),
    ).toBe(true);
  });
});
