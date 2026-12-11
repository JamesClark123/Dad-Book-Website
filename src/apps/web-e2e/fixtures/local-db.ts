/**
 * The DB fixture helper (T028): reaches the database ONLY through the local
 * compose project — SQL piped to `docker compose exec -T postgres psql`, the
 * seed CLI via `docker compose run --rm web node dist/cli/seed.js` — so the
 * harness reads no DATABASE_URL, Postgres publishes no host port, and a
 * remote target can never be reset. Throws unless `E2E_TARGET=local`.
 */

import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

const assertLocal = (): void => {
  if ((process.env.E2E_TARGET ?? 'local') !== 'local') {
    throw new Error(
      'local-db fixtures only run against E2E_TARGET=local — a remote target must never be reset',
    );
  }
};

const compose = (args: readonly string[], input?: string): string => {
  assertLocal();
  return execFileSync('docker', ['compose', ...args], {
    cwd: repoRoot,
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'inherit'],
  });
};

/** Runs SQL inside the compose project's postgres service. */
export const sql = (statements: string): string =>
  compose(
    ['exec', '-T', 'postgres', 'psql', '-U', 'tms', '-d', 'tms', '-v', 'ON_ERROR_STOP=1'],
    statements,
  );

export const truncateAll = (): void => {
  sql(
    'TRUNCATE photo_blob, photo_version, book, author_profile, site_settings, session, admin_account, email_throttle, source_throttle, photo CASCADE;',
  );
};

export const SEED_EMAIL = 'owner@example.com';
export const SEED_PASSWORD = 'e2e-owner-password-123';

/** The one sanctioned first-admin path (contracts/ops-cli.md). */
export const seedAdmin = (): void => {
  compose([
    'run',
    '--rm',
    '-e',
    `SEED_ADMIN_EMAIL=${SEED_EMAIL}`,
    '-e',
    `SEED_ADMIN_PASSWORD=${SEED_PASSWORD}`,
    'web',
    'node',
    'dist/cli/seed.js',
  ]);
};
