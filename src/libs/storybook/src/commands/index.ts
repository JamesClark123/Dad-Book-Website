/**
 * Vitest browser-mode custom commands (registered in each package's
 * `vitest.config.ts` via `browser.commands`). The command runs in the Vitest
 * Node process with Playwright access to the test iframe; the browser-side
 * helpers in `@tms/storybook/visual` call it through
 * `commands.tmsVisualMatch`. The capture is the iframe's `<body>` with
 * animations disabled, so it reflects the page at the viewport the test set.
 */

/// <reference types="@vitest/browser/providers/playwright" />

import type { BrowserCommand } from 'vitest/node';
import { runVisualMatch, type VisualMatchResult } from './visual-match.js';

export type { VisualMatchResult } from './visual-match.js';
export { runVisualMatch } from './visual-match.js';

export const tmsVisualMatch: BrowserCommand<
  [storyFileName: string, name: string]
> = async (context, storyFileName, name): Promise<VisualMatchResult> => {
  const testPath = context.testPath;
  if (testPath === undefined) {
    return {
      outcome: 'mismatch',
      message: 'tmsVisualMatch: the running test has no file path.',
    };
  }
  return runVisualMatch({
    testPath,
    storyFileName,
    name,
    updateBaselines: process.env.UPDATE_SCREENSHOTS === '1',
    capture: () =>
      context.iframe
        .locator('body')
        .screenshot({ animations: 'disabled', timeout: 15_000 }),
  });
};

/** The command map a package spreads into `test.browser.commands`. */
export const storybookCommands = { tmsVisualMatch };

/**
 * The outer page Vitest's orchestrator hosts the test iframe in. Vitest
 * scales the iframe down to fit this page, and Playwright's default page
 * (1280×720) is shorter than every viewport in the catalogue, so captures
 * came out scaled and anything below the outer fold depended on what
 * Chromium happened to paint. A page wider than the widest viewport and
 * taller than any story keeps the iframe at 1:1 and fully on screen; the
 * visual test grows the iframe to the story's height before capturing.
 */
export const VISUAL_OUTER_PAGE = { width: 1600, height: 4000 } as const;

/** The browser instance every browser-mode suite runs (`test.browser.instances`). */
export const storybookBrowserInstance = {
  browser: 'chromium',
  context: { viewport: VISUAL_OUTER_PAGE },
} as const;

declare module '@vitest/browser/context' {
  interface BrowserCommands {
    tmsVisualMatch: (storyFileName: string, name: string) => Promise<VisualMatchResult>;
  }
}
