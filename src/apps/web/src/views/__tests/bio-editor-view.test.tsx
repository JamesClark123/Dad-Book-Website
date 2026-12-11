/**
 * The bio editor can't produce a document the server refuses (research
 * R10): what TipTap's `getJSON()` emits after Enter, Shift+Enter and paste
 * goes through the server's own `parseBio` for both bio kinds. Also: the
 * editable area's accessible name, and the hidden field a native post sends.
 */

import { parseBio } from '@tms/domain/rich-text';
import { userEvent } from '@vitest/browser/context';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import type { BioEditorKind } from '../../hooks/use-bio-editor.js';
import { BioEditorView } from '../bio-editor-view.js';

const START = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start' }] }],
};

interface Captured {
  json: unknown;
}

const Harness = ({
  kind,
  captured,
  error = null,
}: {
  readonly kind: BioEditorKind;
  readonly captured: Captured;
  readonly error?: string | null;
}) => {
  const [value, setValue] = useState<unknown>(START);
  return (
    <form>
      <BioEditorView
        id={`bio-${kind}`}
        name="bio"
        label="Bio"
        kind={kind}
        value={value}
        onChange={(json) => {
          captured.json = json;
          setValue(json);
        }}
        error={error}
      />
    </form>
  );
};

const mountEditor = async (kind: BioEditorKind, error: string | null = null) => {
  const captured: Captured = { json: START };
  const screen = await render(<Harness kind={kind} captured={captured} error={error} />);
  await expect.poll(() => screen.container.querySelector('.ProseMirror')).not.toBeNull();
  const editable = screen.container.querySelector('.ProseMirror') as HTMLElement;
  return { screen, captured, editable };
};

const placeCaretAtEnd = async (editable: HTMLElement) => {
  await userEvent.click(editable);
  await userEvent.keyboard('{Control>}{End}{/Control}');
};

const paste = (editable: HTMLElement, html: string, text: string) => {
  const data = new DataTransfer();
  data.setData('text/html', html);
  data.setData('text/plain', text);
  editable.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
  );
};

const expectServerAccepts = (kind: BioEditorKind, json: unknown) => {
  const parsed = parseBio(kind, json);
  expect(parsed.ok, JSON.stringify(json)).toBe(true);
  return parsed;
};

describe.each(['short-bio', 'full-bio'] as const)('%s editor', (kind) => {
  it('Enter, Shift+Enter, and typing produce a document the server accepts', async () => {
    const { captured, editable } = await mountEditor(kind);
    await placeCaretAtEnd(editable);
    await userEvent.keyboard(' one{Enter}two{Shift>}{Enter}{/Shift}three');
    const parsed = expectServerAccepts(kind, captured.json);
    expect(parsed.ok && parsed.doc.textContent).toContain('three');
  });

  it('pasting several paragraphs and line breaks produces a document the server accepts', async () => {
    const { captured, editable } = await mountEditor(kind);
    await placeCaretAtEnd(editable);
    paste(
      editable,
      '<p>First pasted paragraph.</p><p>Second line one<br>second line two</p>',
      'First pasted paragraph.\n\nSecond line one\nsecond line two',
    );
    await expect.poll(() => JSON.stringify(captured.json)).toContain('second line two');
    expectServerAccepts(kind, captured.json);
  });

  it('pasted plain text with line breaks is accepted too', async () => {
    const { captured, editable } = await mountEditor(kind);
    await placeCaretAtEnd(editable);
    const data = new DataTransfer();
    data.setData('text/plain', 'Line A\nLine B\n\nLine C');
    editable.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    await expect.poll(() => JSON.stringify(captured.json)).toContain('Line C');
    expectServerAccepts(kind, captured.json);
  });
});

describe('the short-bio editor stays one paragraph', () => {
  it('Enter does not start a second paragraph', async () => {
    const { captured, editable } = await mountEditor('short-bio');
    await placeCaretAtEnd(editable);
    await userEvent.keyboard('{Enter}more');
    const json = captured.json as { content: unknown[] };
    expect(json.content).toHaveLength(1);
    expectServerAccepts('short-bio', json);
  });

  it('pasted paragraphs are all kept, joined by line breaks', async () => {
    const { captured, editable } = await mountEditor('short-bio');
    await placeCaretAtEnd(editable);
    paste(editable, '<p>One.</p><ul><li><p>Two.</p></li></ul><p>Three.</p>', '');
    await expect.poll(() => JSON.stringify(captured.json)).toContain('Three.');
    const parsed = expectServerAccepts('short-bio', captured.json);
    expect(parsed.ok && parsed.doc.childCount).toBe(1);
    expect(parsed.ok && parsed.doc.textContent).toBe('StartOne.\nTwo.\nThree.');
  });
});

describe('accessibility and the native form field', () => {
  it('names the editable area by its label and describes it by the error', async () => {
    const { editable, screen } = await mountEditor('full-bio', 'Links must be https.');
    expect(editable.getAttribute('role')).toBe('textbox');
    expect(editable.getAttribute('aria-labelledby')).toBe('bio-full-bio-label');
    expect(editable.getAttribute('aria-describedby')).toBe('bio-full-bio-error');
    await expect
      .element(screen.getByRole('textbox', { name: 'Bio' }))
      .toBeInTheDocument();
  });

  it('a hidden field carries the current JSON for a native post', async () => {
    const { captured, editable, screen } = await mountEditor('short-bio');
    const form = screen.container.querySelector('form') as HTMLFormElement;
    expect(JSON.parse(String(new FormData(form).get('field_bio')))).toEqual(START);
    await placeCaretAtEnd(editable);
    await userEvent.keyboard('!');
    await expect
      .poll(() => JSON.parse(String(new FormData(form).get('field_bio'))))
      .toEqual(captured.json);
  });
});
