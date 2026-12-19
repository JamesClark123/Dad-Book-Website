import { defineConfig } from 'vitest/config';
import { baseCoverage } from '../../../vitest.base.js';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests/**/*.test.ts'],
    exclude: ['**/*.perf.test.ts', '**/node_modules/**'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    coverage: baseCoverage([
      // The forked child entry: process glue over the unit-tested processJob,
      // executed only inside the uninstrumented worker process (README).
      'src/worker-main.ts',
    ]),
  },
});
