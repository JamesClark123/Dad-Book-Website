/**
 * Global setup (T028): for a LOCAL target, resets the compose stack's
 * database, seeds the first admin through the one sanctioned CLI, applies
 * the generated content-plus-photos SQL (scripts/build-fixtures.ts), and
 * sets `launched` AND `launched_once` together — the only state the app
 * itself can produce (data-model.md) — so the public-page suites run
 * against a live site instead of the FR-018f 503. Remote targets are
 * assumed launched with content and are only read.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedAdmin, sql, truncateAll } from './fixtures/local-db.js';

const here = dirname(fileURLToPath(import.meta.url));

export default function globalSetup(): void {
  if ((process.env.E2E_TARGET ?? 'local') !== 'local') {
    return;
  }
  truncateAll();
  seedAdmin();
  const fixtureSql = join(here, 'fixtures', 'generated', 'content.sql');
  if (existsSync(fixtureSql)) {
    sql(readFileSync(fixtureSql, 'utf8'));
  }
  sql('UPDATE site_settings SET launched = true, launched_once = true WHERE id = 1;');
}
