# @tms/web-e2e

Playwright E2E for `@tms/web` (Rule VI).

## Targets (`E2E_TARGET`)

- `local` (default): the repo-root compose stack on `127.0.0.1:3000`. The
  global setup resets the database **through the compose project only**
  (`docker compose exec -T postgres psql`, the seed CLI via
  `docker compose run --rm web`), seeds, applies the generated content
  fixtures, and launches the site.
- Any URL: a remote deployment, assumed launched with content; suites only
  read, and the stateful projects are skipped.

**Recorded Rule VIII deviation**: `E2E_TARGET` (and `E2E_PERF`) are read
directly in `playwright.config.ts` — Rule VI's own contract names the
variable for configs; this package reads no other environment.

## Fixtures

`pnpm build-fixtures` runs the checked-in photos (`fixtures/photos/`,
generated in-repo with sharp) through the REAL `@tms/images` pipeline (the
TypeScript worker via tsx) and emits `fixtures/generated/content.sql`
(gitignored), which the global setup applies for local targets.

## Projects

- `public` — US1–US3 suites, both targets.
- `admin-content` / `admin-accounts` — stateful, ordered via
  `dependencies`, **local target only**.
- `perf` — SC-007 (T034a); only with `E2E_PERF=1`, never in the default
  run (CI schedules it nightly).
