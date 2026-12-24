/**
 * Baseline locations (naming-and-layout skill): a story file's
 * visual-regression baselines live in
 * `__stories/__screenshots__/<file>.stories.tsx/<subject>-<category>-<theme>.png`,
 * colocated with the stories. Tests live in a sibling `__tests/` directory,
 * so the paths are derived from the running test file's path (which the
 * Vitest browser command receives as `testPath`).
 */

import { dirname, join } from 'node:path';

export interface BaselineLocation {
  readonly directory: string;
  readonly baselinePath: string;
  readonly actualPath: string;
  readonly diffPath: string;
}

export const baselineLocation = (
  testPath: string,
  storyFileName: string,
  name: string,
): BaselineLocation => {
  const directory = join(
    dirname(testPath),
    '..',
    '__stories',
    '__screenshots__',
    storyFileName,
  );
  return {
    directory,
    baselinePath: join(directory, `${name}.png`),
    actualPath: join(directory, `${name}.actual.png`),
    diffPath: join(directory, `${name}.diff.png`),
  };
};
