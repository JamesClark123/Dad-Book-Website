/**
 * useBioEditor (T048; research R10): a TipTap editor whose schema matches
 * the server's bio schema for the kind, named by its visible label and
 * described by its error, reporting every change as ProseMirror JSON.
 * Client-only (`immediatelyRender: false`): null until mounted.
 * - Short bio: pasting several paragraphs keeps all of them, as one
 *   paragraph with line breaks (the schema allows one paragraph only).
 */

import Link from '@tiptap/extension-link';
import { type EditorOptions, Node, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useEffect } from 'react';

export type BioEditorKind = 'short-bio' | 'full-bio';

/** The short bio's document: exactly one paragraph (shortBioSchema). */
const SingleParagraphDocument = Node.create({
  name: 'doc',
  topNode: true,
  content: 'paragraph',
});

/** The extensions that make the editor's schema match the server's. */
export const bioExtensions = (kind: BioEditorKind) => {
  const full = kind === 'full-bio';
  return [
    StarterKit.configure({
      document: full ? undefined : false,
      heading: full ? { levels: [2, 3] } : false,
      bulletList: full ? undefined : false,
      orderedList: full ? undefined : false,
      listItem: full ? undefined : false,
      listKeymap: full ? undefined : false,
      blockquote: false,
      codeBlock: false,
      code: false,
      strike: false,
      horizontalRule: false,
      underline: false,
      link: false,
    }),
    ...(full ? [] : [SingleParagraphDocument]),
    Link.configure({ openOnClick: false, autolink: false }),
  ];
};

const editorAttributes = (id: string, hasError: boolean): Record<string, string> => ({
  role: 'textbox',
  'aria-multiline': 'true',
  'aria-labelledby': `${id}-label`,
  ...(hasError ? { 'aria-describedby': `${id}-error`, 'aria-invalid': 'true' } : {}),
});

type HandlePaste = NonNullable<NonNullable<EditorOptions['editorProps']>['handlePaste']>;
type PasteView = Parameters<HandlePaste>[0];
type PastedSlice = Parameters<HandlePaste>[2];

/** ProseMirror node JSON, as `Fragment.toJSON()` emits it. */
export interface PastedNodeJson {
  readonly type: string;
  readonly content?: readonly PastedNodeJson[];
  readonly [key: string]: unknown;
}

const INLINE_TYPES = new Set(['text', 'hardBreak']);

/** The inline content of pasted nodes, consecutive blocks joined by a line
 * break: two pasted paragraphs become one paragraph with a break. */
export const flattenToInline = (
  nodes: readonly PastedNodeJson[],
): readonly PastedNodeJson[] => {
  const inline: PastedNodeJson[] = [];
  for (const node of nodes) {
    if (INLINE_TYPES.has(node.type)) {
      inline.push(node);
      continue;
    }
    const content = flattenToInline(node.content ?? []);
    if (content.length > 0 && inline.length > 0) {
      inline.push({ type: 'hardBreak' });
    }
    inline.push(...content);
  }
  return inline;
};

/**
 * The short bio is one paragraph, so ProseMirror would drop every pasted
 * paragraph after the first. Paste them as one paragraph instead, the
 * paragraph breaks turned into line breaks, so nothing pasted is lost.
 */
export const pasteAsOneParagraph = (view: PasteView, slice: PastedSlice): boolean => {
  if (slice.content.childCount <= 1) {
    return false; // inline content or a single paragraph pastes as usual
  }
  const json = (slice.content.toJSON() ?? []) as readonly PastedNodeJson[];
  const nodes = flattenToInline(json).map((node) => view.state.schema.nodeFromJSON(node));
  const transaction = view.state.tr.deleteSelection();
  transaction.insert(transaction.selection.from, nodes);
  view.dispatch(transaction.scrollIntoView());
  return true;
};

const bioEditorProps = (id: string, kind: BioEditorKind, hasError: boolean) => ({
  attributes: editorAttributes(id, hasError),
  ...(kind === 'short-bio'
    ? {
        handlePaste: (view: PasteView, _event: ClipboardEvent, slice: PastedSlice) =>
          pasteAsOneParagraph(view, slice),
      }
    : {}),
});

/** Options are re-applied on every render (@tiptap/react), so the label,
 * error, and paste handling stay current without recreating the editor. */
export const useBioEditor = (
  id: string,
  kind: BioEditorKind,
  value: unknown,
  onChange: (json: unknown) => void,
  hasError: boolean,
) => {
  const editor = useEditor({
    immediatelyRender: false,
    extensions: bioExtensions(kind),
    content: (value as object | null) ?? undefined,
    editorProps: bioEditorProps(id, kind, hasError),
    onUpdate: ({ editor: current }) => onChange(current.getJSON()),
  });
  useEffect(() => () => editor?.destroy(), [editor]);
  return editor;
};
