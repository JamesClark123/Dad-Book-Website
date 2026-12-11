import { describe, expect, it } from 'vitest';
import {
  normalizeHtml,
  normalizeVolatileIds,
  prettyPrintHtml,
} from '../visual/normalize-html.js';

describe('normalizeVolatileIds', () => {
  it('replaces React useId tokens', () => {
    expect(normalizeVolatileIds('<div id=":r0:" aria-labelledby=":r1:"/>')).toBe(
      '<div id="[id]" aria-labelledby="[id]"/>',
    );
  });

  it('replaces React 19 «r» tokens, Radix-prefixed included', () => {
    expect(normalizeVolatileIds('<button aria-controls="radix-«r2»">x</button>')).toBe(
      '<button aria-controls="radix-[id]">x</button>',
    );
  });

  it('leaves stable markup alone', () => {
    const html = '<section id="buy" class="hero">Buy</section>';
    expect(normalizeVolatileIds(html)).toBe(html);
  });
});

describe('prettyPrintHtml', () => {
  it('indents nested elements one per line', () => {
    expect(prettyPrintHtml('<div><span>hi</span></div>')).toBe(
      '<div>\n  <span>\n    hi\n  </span>\n</div>',
    );
  });

  it('does not indent after void elements', () => {
    expect(prettyPrintHtml('<div><img src="x.png"><p>t</p></div>')).toBe(
      '<div>\n  <img src="x.png">\n  <p>\n    t\n  </p>\n</div>',
    );
  });

  it('handles self-closing and sibling structures', () => {
    expect(prettyPrintHtml('<ul><li>a</li><li>b</li></ul><br/>')).toBe(
      '<ul>\n  <li>\n    a\n  </li>\n  <li>\n    b\n  </li>\n</ul>\n<br/>',
    );
  });

  it('drops inter-tag whitespace so formatting noise cannot churn snapshots', () => {
    expect(prettyPrintHtml('<div>\n   <p>x</p>\n </div>')).toBe(
      prettyPrintHtml('<div><p>x</p></div>'),
    );
  });
});

describe('normalizeHtml', () => {
  it('composes both normalizations', () => {
    expect(normalizeHtml('<div id=":r5:"><b>g</b></div>')).toBe(
      '<div id="[id]">\n  <b>\n    g\n  </b>\n</div>',
    );
  });
});
