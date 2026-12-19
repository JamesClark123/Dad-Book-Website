/**
 * Allowlist HTML renderer for the bios (research R10; T010). Renders only
 * the schema's nodes and marks — untrusted HTML can never pass through,
 * because the input is a validated ProseMirror document, every text chunk
 * and attribute value is escaped, and anything outside the allowlist has
 * already been refused by `parseBio` (which this re-runs defensively:
 * corrupt stored JSON throws rather than rendering).
 */

import type { Mark, Node as ProseMirrorNode } from 'prosemirror-model';
import type { BioKind } from './schema.js';
import { parseBio } from './validate.js';

export const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const renderLinkOpen = (mark: Mark): string => {
  const href = String(mark.attrs.href ?? '');
  const external = href.startsWith('https://');
  const extra = external ? ' target="_blank" rel="noopener noreferrer"' : '';
  return `<a href="${escapeHtml(href)}"${extra}>`;
};

const MARK_TAGS: Record<string, { open: (mark: Mark) => string; close: string }> = {
  bold: { open: () => '<strong>', close: '</strong>' },
  italic: { open: () => '<em>', close: '</em>' },
  link: { open: renderLinkOpen, close: '</a>' },
};

const renderText = (node: ProseMirrorNode): string => {
  let html = escapeHtml(node.text ?? '');
  // Wrap in reverse so the first mark ends up outermost.
  for (const mark of [...node.marks].reverse()) {
    const tag = MARK_TAGS[mark.type.name];
    if (tag !== undefined) {
      html = `${tag.open(mark)}${html}${tag.close}`;
    }
  }
  return html;
};

const renderChildren = (node: ProseMirrorNode): string => {
  let html = '';
  node.forEach((child) => {
    html += renderNode(child);
  });
  return html;
};

const renderNode = (node: ProseMirrorNode): string => {
  switch (node.type.name) {
    case 'text':
      return renderText(node);
    case 'hardBreak':
      return '<br>';
    case 'paragraph':
      return `<p>${renderChildren(node)}</p>`;
    case 'heading': {
      const level = Number(node.attrs.level);
      return `<h${level}>${renderChildren(node)}</h${level}>`;
    }
    case 'bulletList':
      return `<ul>${renderChildren(node)}</ul>`;
    case 'orderedList':
      return `<ol>${renderChildren(node)}</ol>`;
    case 'listItem':
      return `<li>${renderChildren(node)}</li>`;
    default:
      // Unreachable for parsed documents: the schema admits nothing else.
      return '';
  }
};

export const renderBioHtml = (kind: BioKind, json: unknown): string => {
  const parsed = parseBio(kind, json);
  if (!parsed.ok) {
    throw new Error(`Stored ${kind} document is invalid: ${parsed.message}`);
  }
  return renderChildren(parsed.doc);
};
