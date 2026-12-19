/**
 * PNG baseline comparison for the visual-regression mode. Decodes with
 * pngjs and diffs with pixelmatch; a capture matches its baseline when at
 * most `maxDiffRatio` (default 1%) of pixels differ — the tolerance
 * `figma-storybook.md` refers to. Runs in the Vitest Node process (browser
 * command), never in the browser.
 */

import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

export interface CompareOptions {
  /** Per-pixel colour distance tolerance handed to pixelmatch. */
  readonly pixelThreshold?: number;
  /** Highest acceptable share of differing pixels, 0–1. */
  readonly maxDiffRatio?: number;
}

export type CompareOutcome =
  | { readonly kind: 'match'; readonly diffRatio: number }
  | {
      readonly kind: 'mismatch';
      readonly diffRatio: number;
      readonly maxDiffRatio: number;
      readonly diffPng: Buffer;
    }
  | {
      readonly kind: 'size-mismatch';
      readonly actualSize: readonly [number, number];
      readonly baselineSize: readonly [number, number];
    };

export const DEFAULT_PIXEL_THRESHOLD = 0.1;
export const DEFAULT_MAX_DIFF_RATIO = 0.01;

export const comparePng = (
  actual: Buffer,
  baseline: Buffer,
  options: CompareOptions = {},
): CompareOutcome => {
  const pixelThreshold = options.pixelThreshold ?? DEFAULT_PIXEL_THRESHOLD;
  const maxDiffRatio = options.maxDiffRatio ?? DEFAULT_MAX_DIFF_RATIO;

  const actualPng = PNG.sync.read(actual);
  const baselinePng = PNG.sync.read(baseline);

  if (actualPng.width !== baselinePng.width || actualPng.height !== baselinePng.height) {
    return {
      kind: 'size-mismatch',
      actualSize: [actualPng.width, actualPng.height],
      baselineSize: [baselinePng.width, baselinePng.height],
    };
  }

  const { width, height } = actualPng;
  const diff = new PNG({ width, height });
  const differing = pixelmatch(
    actualPng.data,
    baselinePng.data,
    diff.data,
    width,
    height,
    { threshold: pixelThreshold },
  );
  const diffRatio = differing / (width * height);

  if (diffRatio > maxDiffRatio) {
    return {
      kind: 'mismatch',
      diffRatio,
      maxDiffRatio,
      diffPng: PNG.sync.write(diff),
    };
  }
  return { kind: 'match', diffRatio };
};
