/**
 * The two bio document schemas (research R10; T010), as ProseMirror schemas
 * matching the TipTap node/mark names the admin editor produces:
 *
 * - **short-bio** — exactly one paragraph; bold/italic/link marks.
 * - **full-bio** — paragraphs, headings (levels 2–3), bullet/ordered lists;
 *   the same marks.
 * - Both allow `hardBreak` (a line break inside a paragraph, TipTap's
 *   Shift+Enter and how pasted single line breaks arrive), rendered `<br>`.
 *   Without it, pasted text with line breaks would either glue its lines
 *   together or be refused at save.
 *
 * The schema is the allowlist: `Node.fromJSON` drops attributes the schema
 * doesn't declare (TipTap's link `target`/`rel`/`class` included), and
 * `doc.check()` refuses nodes or structure outside it. Link `href` values
 * are validated separately against FR-017a (`validate.ts`).
 */

import { Schema } from 'prosemirror-model';

export type BioKind = 'short-bio' | 'full-bio';

export const FULL_BIO_HEADING_LEVELS = [2, 3] as const;

const marks = {
  bold: {},
  italic: {},
  link: {
    attrs: { href: {} },
    inclusive: false,
  },
} as const;

const textNode = { group: 'inline' } as const;

// `leafText` makes a break count as a newline in `textContent`, so share
// descriptions built from a bio keep a space between the broken lines.
const hardBreakNode = {
  group: 'inline',
  inline: true,
  selectable: false,
  leafText: () => '\n',
} as const;

export const shortBioSchema = new Schema({
  topNode: 'doc',
  nodes: {
    doc: { content: 'paragraph' },
    paragraph: { content: 'inline*' },
    text: textNode,
    hardBreak: hardBreakNode,
  },
  marks,
});

export const fullBioSchema = new Schema({
  topNode: 'doc',
  nodes: {
    doc: { content: 'block+' },
    paragraph: { content: 'inline*', group: 'block' },
    heading: {
      attrs: { level: { default: 2 } },
      content: 'inline*',
      group: 'block',
    },
    bulletList: { content: 'listItem+', group: 'block' },
    orderedList: { content: 'listItem+', group: 'block' },
    listItem: { content: 'paragraph block*' },
    text: textNode,
    hardBreak: hardBreakNode,
  },
  marks,
});

export const bioSchema = (kind: BioKind): Schema =>
  kind === 'short-bio' ? shortBioSchema : fullBioSchema;
