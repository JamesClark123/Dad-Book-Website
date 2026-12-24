/**
 * Shared Vitest base configuration (Rule VI, tooling-standards skill).
 *
 * Every package's vitest.config.ts extends these pieces rather than
 * diverging: `@vitest/coverage-v8` with the 90% per-metric floors, and the
 * standard exclusions (generated code, type-only files, build outputs,
 * stories, test support) — each package MAY narrow or extend `exclude`
 * via the `extraExclude` parameter, declared per package.
 */

export const COVERAGE_THRESHOLDS = {
  lines: 90,
  branches: 90,
  functions: 90,
  statements: 90,
} as const;

export const COVERAGE_EXCLUDE_DEFAULTS = [
  '**/dist/**',
  '**/coverage/**',
  '**/__tests/**',
  '**/__stories/**',
  '**/*.stories.{ts,tsx}',
  '**/*.test.{ts,tsx}',
  '**/*.perf.test.{ts,tsx}',
  '**/*.d.ts',
  '**/test-support/**',
  '**/.storybook/**',
  '**/*.config.{ts,js,mjs}',
] as const;

export const baseCoverage = (extraExclude: readonly string[] = []) => ({
  provider: 'v8' as const,
  include: ['src/**/*.{ts,tsx}'],
  exclude: [...COVERAGE_EXCLUDE_DEFAULTS, ...extraExclude],
  thresholds: { ...COVERAGE_THRESHOLDS },
  reporter: ['text-summary'] as ['text-summary'],
});
