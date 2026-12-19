import { defineConfig } from 'vitest/config';
import { baseCoverage } from '../../../vitest.base.js';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests/**/*.test.ts'],
    setupFiles: ['./vitest.setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // The suites share one database; truncation between tests must not race.
    fileParallelism: false,
    coverage: baseCoverage([
      // Introspected by drizzle-kit and this package's own tooling only.
      'src/env.ts',
      // Declarative DDL (tables, enums, checks): drizzle-kit generates the
      // SQL from it, the migration runs against the live test database, and
      // schema.test.ts proves the constraints behave; its config callbacks
      // are not runtime logic (README).
      'src/schema/**',
    ]),
  },
});
