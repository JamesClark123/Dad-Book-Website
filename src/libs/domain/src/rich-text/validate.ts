/**
 * Bio document validation and normalization (research R10, R15; T010).
 *
 * `parseBio` is the single gate stored bio JSON passes through: structural
 * validation against the kind's schema, heading-level limits, and FR-017a
 * validation of every link mark. `normalizeBio` re-serializes through the
 * schema (`Node.fromJSON(...).toJSON()`), which fills default attributes,
 * drops undeclared ones, and orders marks canonically — the normalized form
 * is what gets hashed for per-field saves and stored (FR-013b).
 */

import { Node as ProseMirrorNode } from 'prosemirror-model';
import { validateBioLink } from '../links.js';
import { type BioKind, bioSchema, FULL_BIO_HEADING_LEVELS } from './schema.js';

export type BioJson = Record<string, unknown>;

export type BioParseResult =
  | { readonly ok: true; readonly doc: ProseMirrorNode }
  | { readonly ok: false; readonly message: string };

const checkLinksAndHeadings = (doc: ProseMirrorNode, kind: BioKind): string | null => {
  let problem: string | null = null;
  doc.descendants((node) => {
    if (problem !== null) {
      return false;
    }
    if (
      kind === 'full-bio' &&
      node.type.name === 'heading' &&
      !(FULL_BIO_HEADING_LEVELS as readonly number[]).includes(Number(node.attrs.level))
    ) {
      problem = 'Headings can only be level 2 or 3.';
      return false;
    }
    for (const mark of node.marks) {
      if (mark.type.name === 'link') {
        const result = validateBioLink(String(mark.attrs.href ?? ''));
        if (!result.ok) {
          problem = result.message;
          return false;
        }
      }
    }
    return true;
  });
  return problem;
};

export const parseBio = (kind: BioKind, json: unknown): BioParseResult => {
  let doc: ProseMirrorNode;
  try {
    doc = ProseMirrorNode.fromJSON(bioSchema(kind), json);
    if (doc.type.name !== 'doc') {
      // fromJSON parses any node type; a bio must be a whole document.
      throw new Error('not a document');
    }
    doc.check();
  } catch {
    return {
      ok: false,
      message:
        kind === 'short-bio'
          ? 'The short bio must be a single paragraph of text, with bold, italics, and links only.'
          : 'The biography can only contain paragraphs, headings, lists, bold, italics, and links.',
    };
  }
  const problem = checkLinksAndHeadings(doc, kind);
  if (problem !== null) {
    return { ok: false, message: problem };
  }
  return { ok: true, doc };
};

/** Canonical stored/hashed form; refusals bubble up as-is. */
export const normalizeBio = (
  kind: BioKind,
  json: unknown,
):
  | { readonly ok: true; readonly json: BioJson }
  | { readonly ok: false; readonly message: string } => {
  const parsed = parseBio(kind, json);
  if (!parsed.ok) {
    return parsed;
  }
  return { ok: true, json: parsed.doc.toJSON() as BioJson };
};

/** FR-011d: whitespace-empty, computed from the document's text content. */
export const isEmptyBioDoc = (doc: ProseMirrorNode): boolean =>
  doc.textContent.trim() === '';

export const isEmptyBio = (kind: BioKind, json: unknown): boolean => {
  if (json === null || json === undefined) {
    return true;
  }
  const parsed = parseBio(kind, json);
  return parsed.ok ? isEmptyBioDoc(parsed.doc) : true;
};
