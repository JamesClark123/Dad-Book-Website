/**
 * The shared story test runner: runs every story export of a story file
 * through the five visual-testing modes of Rule VI in Vitest browser mode —
 * render, snapshot, accessibility, interaction (stories with `play`), and
 * visual regression (the `Visual<Category>Dark` exports, which resize the
 * real page and compare pixels against the colocated baseline through the
 * `tmsVisualMatch` browser command).
 *
 * Usage, from a `__tests/<subject>.test.tsx` next to the stories:
 *
 * ```tsx
 * import * as stories from '../__stories/button.stories.js';
 * import { testStories } from '@tms/storybook/visual';
 * testStories('button', stories);
 * ```
 *
 * Browser-only orchestration: the logic it composes (naming, classification,
 * normalization, comparison) lives in sibling modules that are unit-tested
 * in Node; this file is excluded from coverage (see the package README).
 */

import { composeStories } from '@storybook/react';
import { commands, page } from '@vitest/browser/context';
import axe from 'axe-core';
import { type ComponentType, createElement } from 'react';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { VIEWPORT_CATALOGUE } from '../viewports.js';
import { normalizeHtml } from './normalize-html.js';
import {
  baselineName,
  isVisualStoryName,
  type VisualStoryConfig,
} from './visual-regression.js';

type ComposedStoryLike = ComponentType<Record<string, never>> & {
  readonly play?: (context: { canvasElement: HTMLElement }) => Promise<void> | void;
  readonly load?: () => Promise<unknown>;
  readonly parameters?: { readonly visual?: VisualStoryConfig };
};

const settleRendering = async (container: HTMLElement): Promise<void> => {
  await document.fonts.ready;
  await Promise.all(
    Array.from(container.querySelectorAll('img')).map((img) =>
      img.decode().catch(() => undefined),
    ),
  );
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
};

const renderStory = async (story: ComposedStoryLike): Promise<HTMLElement> => {
  await story.load?.();
  const screen = await render(createElement(story));
  await settleRendering(screen.container);
  return screen.container;
};

/**
 * Grows the page to the story's full height (never below the category's
 * height) so the capture is entirely on screen: pixels below the viewport
 * are painted lazily and would otherwise be captured as whatever Chromium
 * had drawn. Layout still happens at the category's width; a story sized to
 * the viewport (`min-h-screen`) just measures as tall as the viewport.
 */
const fitViewportToContent = async (
  viewport: { readonly width: number; readonly height: number },
  container: HTMLElement,
): Promise<void> => {
  const contentHeight = Math.ceil(document.documentElement.scrollHeight);
  if (contentHeight <= viewport.height) {
    return;
  }
  await page.viewport(viewport.width, contentHeight);
  await settleRendering(container);
};

/** Snapshot mode: guards serialized output against unintended structural change. */
export const expectSnapshotMatch = (container: HTMLElement): void => {
  expect(normalizeHtml(container.innerHTML)).toMatchSnapshot();
};

/**
 * Visual-regression mode: captures the page's body at the current viewport
 * and compares it against `<subject>-<category>-dark.png` in the story
 * file's `__screenshots__` directory (created on first run; regenerate with
 * `UPDATE_SCREENSHOTS=1`).
 */
export const expectVisualMatch = async (
  subject: string,
  category: VisualStoryConfig['category'],
  storyFileName = `${subject}.stories.tsx`,
): Promise<void> => {
  const result = await commands.tmsVisualMatch(
    storyFileName,
    baselineName(subject, category),
  );
  if (result.outcome === 'mismatch') {
    throw new Error(result.message);
  }
};

export const testStories = <TModule extends Parameters<typeof composeStories>[0]>(
  subject: string,
  storiesModule: TModule,
): void => {
  const composed = composeStories(storiesModule);
  const entries = Object.entries(composed) as [string, ComposedStoryLike][];
  const regular = entries.filter(([name]) => !isVisualStoryName(name));
  const visual = entries.filter(([name]) => isVisualStoryName(name));

  describe(subject, () => {
    for (const [name, story] of regular) {
      test(`render: ${name}`, async () => {
        const container = await renderStory(story);
        expect(container.firstElementChild).not.toBeNull();
      });

      test(`snapshot: ${name}`, async () => {
        const container = await renderStory(story);
        expectSnapshotMatch(container);
      });

      test(`a11y: ${name}`, async () => {
        const container = await renderStory(story);
        const results = await axe.run(container);
        const summary = results.violations.map(
          (violation) =>
            `${violation.id} (${violation.impact ?? 'n/a'}): ${violation.help} — ` +
            violation.nodes.map((node) => node.target.join(' ')).join('; '),
        );
        expect(summary).toEqual([]);
      });

      if (story.play !== undefined) {
        test(`interaction: ${name}`, async () => {
          const container = await renderStory(story);
          await story.play?.({ canvasElement: container });
        });
      }
    }

    // Visual-regression stories run last (see the testing-discipline skill):
    // applying a viewport resizes the real page, and capturing stories after
    // every other mode removes the resize race.
    for (const [name, story] of visual) {
      test(`visual: ${name}`, async () => {
        const config = story.parameters?.visual;
        if (config === undefined) {
          throw new Error(
            `${name} looks like a visual story but was not built with ` +
              `visualRegression(...).visual(...) — it carries no visual config.`,
          );
        }
        const viewport = VIEWPORT_CATALOGUE[config.category];
        await page.viewport(viewport.width, viewport.height);
        const container = await renderStory(story);
        await config.setup?.({ canvasElement: container });
        await settleRendering(container);
        await fitViewportToContent(viewport, container);
        await expectVisualMatch(subject, config.category);
      });
    }
  });
};
