import { defineConfig } from 'vitest/config';
import { baseCoverage, COVERAGE_THRESHOLDS } from '../../../vitest.base.js';

/**
 * Integration suite: the seams — guards, gate, store health, content
 * readers, and route loaders — against a real test Postgres (the
 * `@tms/main-postgres` non-HTTP test pattern; see the README's testing
 * section). Needs DATABASE_URL (.env). Coverage is scoped to the modules
 * this suite owns; `applyGateHeaders`/`getFullViewGrant` live in gate.ts and
 * are also exercised here.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests/**/*.int.test.{ts,tsx}'],
    setupFiles: ['./vitest.setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    // The suites share one database; truncation must not race.
    fileParallelism: false,
    coverage: {
      ...baseCoverage(),
      include: [
        'src/server/app-context.ts',
        'src/server/gate.ts',
        'src/server/guards.ts',
        'src/server/public-content.ts',
        'src/server/public-photo-set.ts',
        'src/server/photo-visibility.ts',
        'src/server/request-singletons.ts',
        'src/server/image-response.ts',
        'src/server/app.ts',
        'src/server/store-health.ts',
        'src/server/sign-in.ts',
        'src/server/change-password.ts',
        'src/server/account-actions.ts',
        'src/server/content-action.ts',
        'src/server/photo-upload.ts',
        'src/server/photo-pickers.ts',
        // Route files gain integration tests with their tasks; the admin
        // routes' suites are T054 (in progress on this branch).
        'src/routes/_site.tsx',
        'src/routes/_site._index.tsx',
        'src/routes/_site.about.tsx',
        'src/routes/healthz.ts',
        'src/routes/[robots.txt].ts',
        'src/routes/[favicon.ico].ts',
        'src/routes/images.$photoId.$file.ts',
        'src/routes/admin.launch.ts',
        'src/routes/admin.accounts.tsx',
      ],
      thresholds: { ...COVERAGE_THRESHOLDS },
    },
  },
});
