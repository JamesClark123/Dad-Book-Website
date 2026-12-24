/**
 * The visual-regression story factory (testing-discipline skill): each
 * package declares its viewport set once in `src/test-support/visualStories.ts`
 * via `visualRegression(set)` (the second of the two mandated declaration
 * sites) and builds its `Visual<Category>Dark` story exports with the
 * returned `visual(...)` helper. Baselines are named
 * `<subject>-<category>-dark` (single dark theme, Amendment B).
 *
 * A story whose subject only looks right after some interaction passes a
 * `setup` step rather than a hand-written play function, so the setup runs
 * after the viewport resize and measures the layout at the captured width.
 */

import { type ViewportCategory, VIEWPORT_CATALOGUE } from '../viewports.js';

/** The single theme the design system defines (Amendment B). */
export const THEMES = ['dark'] as const;
export type Theme = (typeof THEMES)[number];

export interface VisualSetupContext {
  readonly canvasElement: HTMLElement;
}

export interface VisualStoryConfig {
  readonly category: ViewportCategory;
  readonly theme: Theme;
  readonly setup?: (context: VisualSetupContext) => Promise<void> | void;
}

/** The shape `visual(...)` returns: a CSF3 story annotation object. */
export interface VisualStoryAnnotations {
  readonly args?: Record<string, unknown>;
  readonly globals: { readonly viewport: { readonly value: ViewportCategory } };
  readonly parameters: { readonly visual: VisualStoryConfig };
  readonly tags: readonly string[];
}

export interface VisualOptions {
  readonly args?: Record<string, unknown>;
  readonly setup?: (context: VisualSetupContext) => Promise<void> | void;
}

export interface VisualRegressionDeclaration {
  readonly set: readonly ViewportCategory[];
  readonly visual: (
    category: ViewportCategory,
    options?: VisualOptions,
  ) => VisualStoryAnnotations;
}

/** Baseline name per the testing-discipline skill: `<subject>-<category>-<theme>`. */
export const baselineName = (
  subject: string,
  category: ViewportCategory,
  theme: Theme = 'dark',
): string => `${subject}-${category}-${theme}`;

/** The canonical export identifier for a visual story, e.g. `VisualMobileDark`. */
export const visualExportName = (
  category: ViewportCategory,
  theme: Theme = 'dark',
): string => {
  const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
  return `Visual${capitalize(category)}${capitalize(theme)}`;
};

export const isVisualStoryName = (name: string): boolean => /^Visual[A-Z]/.test(name);

export const visualRegression = (
  set: readonly ViewportCategory[],
): VisualRegressionDeclaration => ({
  set,
  visual: (category, options = {}) => {
    if (!set.includes(category)) {
      throw new Error(
        `Viewport category "${category}" is not in this package's declared set ` +
          `[${set.join(', ')}] — widen the set in test-support/visualStories.ts ` +
          `(a one-line change), never per story (see the testing-discipline skill).`,
      );
    }
    // Referencing the catalogue here fails fast on a category the catalogue
    // does not define, keeping stories off bespoke widths.
    const viewport = VIEWPORT_CATALOGUE[category];
    return {
      ...(options.args === undefined ? {} : { args: options.args }),
      globals: { viewport: { value: viewport.category } },
      parameters: {
        visual: {
          category,
          theme: 'dark',
          ...(options.setup === undefined ? {} : { setup: options.setup }),
        },
      },
      tags: ['visual'],
    };
  },
});
