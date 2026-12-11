import { defineConfig } from 'vitest/config';
import { baseCoverage } from '../../../vitest.base.js';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests/**/*.test.ts'],
    coverage: baseCoverage([
      // Generated password-list asset (scripts/generate-breached-passwords.mjs).
      'src/generated/**',
    ]),
  },
});
