// Browser-only surface: the Node-side pieces (`baselineLocation`,
// `comparePng`) are deliberately NOT re-exported here — they import
// `node:path`/`pngjs`, which Vite externalizes in browser mode, and their
// only consumer is the `./commands` entry, which imports them directly.
export {
  normalizeHtml,
  normalizeVolatileIds,
  prettyPrintHtml,
} from './normalize-html.js';
export {
  expectSnapshotMatch,
  expectVisualMatch,
  testStories,
} from './test-stories.js';
export {
  baselineName,
  isVisualStoryName,
  THEMES,
  visualExportName,
  visualRegression,
} from './visual-regression.js';
export type {
  Theme,
  VisualOptions,
  VisualRegressionDeclaration,
  VisualSetupContext,
  VisualStoryAnnotations,
  VisualStoryConfig,
} from './visual-regression.js';
