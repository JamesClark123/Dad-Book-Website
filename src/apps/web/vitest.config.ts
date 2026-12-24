import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
// Relative import (not `@tms/storybook/commands`): Vitest loads this config
// in plain Node, which cannot execute a linked workspace package's `.ts`
// sources; the relative path makes esbuild bundle them into the config.
import {
  storybookBrowserInstance,
  storybookCommands,
} from '../../libs/storybook/src/commands/index.js';
import { baseCoverage, COVERAGE_THRESHOLDS } from '../../../vitest.base.js';

/**
 * Unit suite, two projects: `node` for the pure server modules (.ts) and
 * `browser` (Vitest browser mode, chromium) for components and the five
 * story visual modes (.tsx). Coverage is scoped to the files these suites
 * own; the database-touching modules and route modules belong to the
 * integration suite (vitest.integration.config.ts), and the process entries
 * are covered by the compose boot + E2E layers — see the README.
 */
export default defineConfig({
  test: {
    // Visual captures resize the real page; files must not share it
    // concurrently (the testing-discipline skill's ordering, across files).
    fileParallelism: false,
    coverage: {
      ...baseCoverage(),
      include: [
        'src/cli/selftest-report.ts',
        'src/server/csp.ts',
        'src/server/edit-forms.ts',
        'src/server/form-specs.ts',
        'src/pages/admin-photos/**/*.{ts,tsx}',
        'src/server/upload-body.ts',
        'src/server/upload-gate.ts',
        'src/views/in-app-link.tsx',
        'src/pages/admin-sign-in/**/*.{ts,tsx}',
        'src/pages/admin-change-password/**/*.{ts,tsx}',
        'src/pages/admin-accounts/**/*.{ts,tsx}',
        'src/server/password-hashing.ts',
        'src/server/verify-slots.ts',
        'src/utils/session-ended.ts',
        'src/utils/edit-form-refusals.ts',
        'src/utils/edit-form-kinds.ts',
        'src/utils/comparable-form-values.ts',
        'src/utils/pre-hydration-textareas.ts',
        'src/pages/admin-dashboard/**/*.{ts,tsx}',
        'src/pages/admin-book/**/*.{ts,tsx}',
        'src/pages/admin-site/**/*.{ts,tsx}',
        'src/views/admin-chrome-view.tsx',
        'src/views/admin-form-views.tsx',
        'src/hooks/use-admin-edit-form.ts',
        'src/hooks/use-edit-form-snapshot.ts',
        'src/hooks/use-bio-editor.ts',
        'src/hooks/use-mobile-menu.ts',
        'src/hooks/use-unsaved-changes-guard.ts',
        'src/views/bio-editor-view.tsx',
        'src/utils/edit-form-encoding.ts',
        'src/utils/image-sizes.ts',
        'src/views/admin-placeholder-view.tsx',
        'src/utils/social-platforms.ts',
        'src/server/gate-decision.ts',
        'src/server/photo-urls.ts',
        'src/server/request-limits.ts',
        'src/server/session.ts',
        'src/server/shutdown.ts',
        'src/server/server-timeouts.ts',
        'src/server/source.ts',
        'src/pages/holding/**/*.{ts,tsx}',
        'src/pages/home/**/*.{ts,tsx}',
        'src/pages/about/**/*.{ts,tsx}',
        'src/views/site-header-view.tsx',
        'src/views/site-footer-view.tsx',
        'src/views/social-icon.tsx',
      ],
      thresholds: { ...COVERAGE_THRESHOLDS },
    },
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/__tests/**/*.test.ts'],
          exclude: ['**/node_modules/**', 'src/**/__tests/**/*.int.test.ts'],
        },
      },
      {
        plugins: [tailwindcss()],
        test: {
          name: 'browser',
          include: ['src/**/__tests/**/*.test.tsx'],
          exclude: ['**/node_modules/**', 'src/**/__tests/**/*.int.test.tsx'],
          setupFiles: ['./src/test-support/browser-setup.ts'],
          browser: {
            enabled: true,
            provider: 'playwright',
            headless: true,
            screenshotFailures: false,
            instances: [storybookBrowserInstance],
            commands: storybookCommands,
          },
        },
      },
    ],
  },
});
