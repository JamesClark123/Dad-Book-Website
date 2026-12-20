/**
 * Serialized-output normalization for the snapshot mode. React and Radix
 * generate per-render identifiers (`:r0:`-style useId values and
 * `radix-:r0:`/`radix-«r0»` element ids) that change with render order, so
 * raw `innerHTML` snapshots would churn without a structural change. The
 * normalizer replaces those volatile tokens with stable placeholders and
 * pretty-prints the markup so diffs stay readable.
 */

const VOLATILE_ID_PATTERNS: readonly RegExp[] = [
  /:r[0-9a-z]+:/gi, // React useId (and Radix ids built from it)
  /«r[0-9a-z]+»/gi, // React 19 useId format
];

export const normalizeVolatileIds = (html: string): string => {
  let result = html;
  for (const pattern of VOLATILE_ID_PATTERNS) {
    result = result.replace(pattern, '[id]');
  }
  return result;
};

/** Indent markup one tag per line; attribute order is left as rendered. */
export const prettyPrintHtml = (html: string): string => {
  const tokens = html
    .replace(/>\s+</g, '><')
    .split(/(?=<)|(?<=>)/g)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);

  const lines: string[] = [];
  let depth = 0;
  for (const token of tokens) {
    const isClosing = /^<\//.test(token);
    const isSelfClosing =
      /\/>$/.test(token) ||
      /^<(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)[\s>]/i.test(
        token,
      );
    const isOpening = /^</.test(token) && !isClosing && !isSelfClosing;
    if (isClosing) {
      depth = Math.max(0, depth - 1);
    }
    lines.push(`${'  '.repeat(depth)}${token}`);
    if (isOpening) {
      depth += 1;
    }
  }
  return lines.join('\n');
};

export const normalizeHtml = (html: string): string =>
  prettyPrintHtml(normalizeVolatileIds(html));
