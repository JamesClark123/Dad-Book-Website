/**
 * Node-side core of the visual-regression command: captures are compared
 * against the colocated baseline; a missing baseline is created on first
 * run, `UPDATE_SCREENSHOTS=1` regenerates it, and a mismatch writes
 * `<name>.actual.png` and `<name>.diff.png` beside the baseline for review.
 * Pure of Vitest: the browser command in `index.ts` is a thin adapter, so
 * this logic is unit-testable with a fake capture.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { baselineLocation } from '../visual/baseline-path.js';
import { comparePng } from '../visual/compare-png.js';

export type VisualMatchResult =
  | { readonly outcome: 'match' | 'created' | 'updated' }
  | { readonly outcome: 'mismatch'; readonly message: string };

export interface VisualMatchRequest {
  readonly testPath: string;
  readonly storyFileName: string;
  readonly name: string;
  readonly updateBaselines: boolean;
  readonly capture: () => Promise<Buffer>;
}

const removeArtifacts = (...paths: readonly string[]): void => {
  for (const path of paths) {
    rmSync(path, { force: true });
  }
};

export const runVisualMatch = async (
  request: VisualMatchRequest,
): Promise<VisualMatchResult> => {
  const location = baselineLocation(
    request.testPath,
    request.storyFileName,
    request.name,
  );
  const actual = await request.capture();
  mkdirSync(location.directory, { recursive: true });

  if (!existsSync(location.baselinePath) || request.updateBaselines) {
    const created = !existsSync(location.baselinePath);
    writeFileSync(location.baselinePath, actual);
    removeArtifacts(location.actualPath, location.diffPath);
    return { outcome: created ? 'created' : 'updated' };
  }

  const baseline = readFileSync(location.baselinePath);
  const result = comparePng(actual, baseline);

  if (result.kind === 'match') {
    removeArtifacts(location.actualPath, location.diffPath);
    return { outcome: 'match' };
  }

  writeFileSync(location.actualPath, actual);
  if (result.kind === 'size-mismatch') {
    removeArtifacts(location.diffPath);
    return {
      outcome: 'mismatch',
      message:
        `Visual baseline "${request.name}" size changed: baseline is ` +
        `${result.baselineSize.join('×')}, capture is ${result.actualSize.join('×')}. ` +
        `Review ${location.actualPath}; rerun with UPDATE_SCREENSHOTS=1 to accept.`,
    };
  }

  writeFileSync(location.diffPath, result.diffPng);
  return {
    outcome: 'mismatch',
    message:
      `Visual baseline "${request.name}" differs: ${(result.diffRatio * 100).toFixed(2)}% ` +
      `of pixels changed (tolerance ${(result.maxDiffRatio * 100).toFixed(2)}%). ` +
      `Review ${location.diffPath}; rerun with UPDATE_SCREENSHOTS=1 to accept.`,
  };
};
