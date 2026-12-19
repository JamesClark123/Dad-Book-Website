// The coverage-free perf suite (research R16): wall-clock assertions flake
// under v8 coverage on shared runners, so `test:perf` runs the
// `*.perf.test.ts` files that `test:unit` excludes, with coverage off
// (T003's nightly workflow).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests/**/*.perf.test.ts'],
    testTimeout: 300_000,
    hookTimeout: 300_000,
  },
});
