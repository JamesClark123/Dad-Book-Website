/**
 * BioEditorView: the TipTap rich-text editor for the two bios (T048;
 * research R10). The editor's node/mark set mirrors the server schema —
 * short bio: one paragraph (Enter adds nothing; Shift+Enter breaks the
 * line), full bio: paragraphs, headings 2–3, lists; both: bold/italic,
 * links, line breaks — so it can't produce a document the server refuses.
 * Its JSON is still re-validated and normalized server-side (`parseBio`);
 * this editor is a convenience, never the safety boundary.
 * - The editable area is named by the visible label (`aria-labelledby`)
 *   and described by the field error when there is one.
 * - Client-only (`immediatelyRender: false`). A hidden `field_<name>` input
 *   carries the current JSON, so a submission before hydration (or without
 *   JavaScript) posts the loaded bio unchanged and writes nothing new for
 *   this field; until the editor mounts a note says it needs JavaScript.
 * - Link kinds per FR-017a (https, mailto, or `/`, `/about`, `/#buy`);
 *   the server refuses anything else with a field message under the editor.
 */

import { Button } from '@tms/components-react';
import { type Editor, EditorContent } from '@tiptap/react';
import { type BioEditorKind, useBioEditor } from '../hooks/use-bio-editor.js';
import { fieldInputName } from '../utils/edit-form-encoding.js';

export interface BioEditorViewProps {
  readonly id: string;
  /** The form field the bio posts (`field_<name>`, JSON). */
  readonly name: string;
  readonly label: string;
  readonly kind: BioEditorKind;
  /** The normalized ProseMirror JSON from the form snapshot. */
  readonly value: unknown;
  readonly onChange: (json: unknown) => void;
  readonly error?: string | null;
}

const promptForLink = (current: string): string | null => {
  // A prompt keeps the editor dependency-light; the server validates kinds.
  const entered = window.prompt(
    'Link address (https://…, mailto:…, or /, /about, /#buy). Empty removes the link.',
    current,
  );
  return entered === null ? null : entered.trim();
};

const setLinkFromPrompt = (editor: Editor) => {
  const href = promptForLink(String(editor.getAttributes('link').href ?? ''));
  if (href === null) {
    return;
  }
  if (href === '') {
    editor.chain().focus().unsetLink().run();
    return;
  }
  editor.chain().focus().setLink({ href }).run();
};

const BioToolbarView = ({
  editor,
  kind,
  label,
}: {
  readonly editor: Editor;
  readonly kind: BioEditorKind;
  readonly label: string;
}) => (
  <div className="flex flex-wrap gap-2" role="toolbar" aria-label={`${label} formatting`}>
    <Button
      type="button"
      size="sm"
      variant={editor.isActive('bold') ? 'secondary' : 'outline'}
      onClick={() => editor.chain().focus().toggleBold().run()}
    >
      Bold
    </Button>
    <Button
      type="button"
      size="sm"
      variant={editor.isActive('italic') ? 'secondary' : 'outline'}
      onClick={() => editor.chain().focus().toggleItalic().run()}
    >
      Italic
    </Button>
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={() => setLinkFromPrompt(editor)}
    >
      Link
    </Button>
    {kind === 'full-bio' && (
      <>
        <Button
          type="button"
          size="sm"
          variant={editor.isActive('heading', { level: 2 }) ? 'secondary' : 'outline'}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          Heading
        </Button>
        <Button
          type="button"
          size="sm"
          variant={editor.isActive('bulletList') ? 'secondary' : 'outline'}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          List
        </Button>
      </>
    )}
  </div>
);

const serializedBio = (value: unknown): string =>
  value === null || value === undefined ? '' : JSON.stringify(value);

export const BioEditorView = ({
  id,
  name,
  label,
  kind,
  value,
  onChange,
  error = null,
}: BioEditorViewProps) => {
  const editor = useBioEditor(id, kind, value, onChange, error !== null);
  return (
    <div className="flex flex-col gap-2">
      <span id={`${id}-label`} className="font-medium text-sm">
        {label}
      </span>
      <input type="hidden" name={fieldInputName(name)} value={serializedBio(value)} />
      {editor !== null && <BioToolbarView editor={editor} kind={kind} label={label} />}
      <div className="min-h-24 rounded-md border border-input px-3 py-2 text-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/50 [&_.ProseMirror]:outline-none [&_a]:text-primary [&_a]:underline [&_h2]:font-serif [&_h2]:text-xl [&_h3]:font-serif [&_h3]:text-lg [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc">
        {editor === null && (
          <p className="text-muted-foreground">
            Loading the bio editor… It needs JavaScript; the other fields on this form
            save without it.
          </p>
        )}
        <EditorContent editor={editor} />
      </div>
      {error !== null && (
        <p id={`${id}-error`} role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
    </div>
  );
};
