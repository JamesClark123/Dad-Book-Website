/**
 * Playwright config honoring the Rule VI `E2E_TARGET` contract:
 * - `E2E_TARGET=local` (default): the compose stack on 127.0.0.1:3000 —
 *   the same merged stack Rule VII boots; the DB-touching fixtures and the
 *   stateful projects run only here.
 * - `E2E_TARGET=<url>`: a remote deployment, assumed launched with content;
 *   suites only read, and the stateful projects are skipped.
 * `E2E_TARGET` is read directly here rather than through an env.ts — Rule
 * VI's own contract names the variable for configs; the deviation is
 * recorded in the README and plan.md's Complexity Tracking.
 *
 * Projects: the public-page suites run everywhere; `admin-content` (T056),
 * `admin-accounts` (T061) and `admin-upload-queue` (T056's queue flows) are
 * stateful, ordered, and LOCAL-ONLY; the
 * `perf` project (T034a, SC-007) never runs in the default suite — CI
 * schedules it nightly (research R16).
 */

import { defineConfig, devices } from '@playwright/test';

const target = process.env.E2E_TARGET ?? 'local';
export const isLocalTarget = target === 'local';
// Must equal the stack's PUBLIC_ORIGIN — the CSRF check refuses other hosts.
const baseURL = isLocalTarget ? 'http://localhost:3000' : target;

const runPerf = process.env.E2E_PERF === '1';

export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'public',
      testIgnore: [
        '**/perf/**',
        '**/admin-content.spec.ts',
        '**/admin-accounts.spec.ts',
        '**/admin-upload-queue.spec.ts',
      ],
      use: { ...devices['Desktop Chrome'] },
    },
    ...(isLocalTarget
      ? [
          {
            name: 'admin-content',
            testMatch: ['**/admin-content.spec.ts'],
            dependencies: ['public'],
            use: { ...devices['Desktop Chrome'] },
          },
          {
            name: 'admin-accounts',
            testMatch: ['**/admin-accounts.spec.ts'],
            dependencies: ['admin-content'],
            use: { ...devices['Desktop Chrome'] },
          },
          {
            // Resets the store itself; runs last so it disturbs no project.
            name: 'admin-upload-queue',
            testMatch: ['**/admin-upload-queue.spec.ts'],
            dependencies: ['admin-accounts'],
            use: { ...devices['Desktop Chrome'] },
          },
        ]
      : []),
    ...(runPerf
      ? [
          {
            name: 'perf',
            testMatch: ['**/perf/**'],
            use: { ...devices['Desktop Chrome'] },
          },
        ]
      : []),
  ],
});
