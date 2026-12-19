import { defineConfig } from 'vitest/config';
import { baseCoverage } from '../../../vitest.base.js';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests/**/*.test.ts'],
    coverage: baseCoverage([
      // Browser-only glue over the unit-tested modules in this package: it
      // runs inside Vitest browser mode in every CONSUMING package's suite
      // and cannot execute in this package's Node suite (see README).
      'src/visual/test-stories.tsx',
      'src/visual/index.ts',
    ]),
  },
});
