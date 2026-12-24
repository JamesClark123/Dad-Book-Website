import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
// Relative import (not `@tms/storybook/commands`): Vitest loads this config
// in plain Node, which cannot execute a linked workspace package's `.ts`
// sources; the relative path makes esbuild bundle them into the config.
import {
  storybookBrowserInstance,
  storybookCommands,
} from '../../libs/storybook/src/commands/index.js';
import { baseCoverage } from '../../../vitest.base.js';

export default defineConfig({
  plugins: [tailwindcss()],
  test: {
    include: ['src/**/__tests/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test-support/setup.ts'],
    // Visual captures resize the real page; files must not share it
    // concurrently (the testing-discipline skill's ordering, across files).
    fileParallelism: false,
    browser: {
      enabled: true,
      provider: 'playwright',
      headless: true,
      screenshotFailures: false,
      instances: [storybookBrowserInstance],
      commands: storybookCommands,
    },
    coverage: baseCoverage(),
  },
});
