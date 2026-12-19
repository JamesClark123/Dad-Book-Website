# @tms/main-postgres

All database-touching code: the Drizzle schema, SQL migrations, typed
repository functions, and the transactional invariants (FR-019a, research
R15). PostgreSQL 17 is the site's sole durable store — content singletons,
admin accounts, sessions, throttle counters, and photo bytes (research R3).

## Layout

- `src/schema/` — the ten tables (data-model.md). Declarative DDL only;
  drizzle-kit generates `migrations/*.sql` from it (`pnpm generate`).
- `migrations/` — generated SQL plus `apply.sh`, the one-shot runner the
  compose `migrate` service executes (tracking table `_migrations`).
- `src/client.ts` — `createClient(databaseUrl)`; `MIGRATIONS` +
  `migrationsApplied` back the web app's `/healthz` migration check.
- `src/content.ts`, `src/accounts.ts`, `src/photos.ts`, `src/throttle.ts`,
  `src/seed.ts` — the repository functions. Callers pass the client;
  nothing here reads the environment.

## Compose ownership (Rule VII)

This package's `docker-compose.yml` owns the `postgres` service, its named
volume, and the one-shot `migrate` service. **No host port is published** —
the web app connects over the compose network, and the E2E fixtures reach
the database only through `docker compose exec` (plan.md Complexity
Tracking). The local credentials in the compose file are local-only
(nothing can reach the port from outside the compose network).

## Environment variables (Rule VIII)

`src/env.ts` (Zod) parses `DATABASE_URL` for this package's own tooling:
drizzle-kit and the integration tests. Loader: `dotenv`, imported first by
each entrypoint (`drizzle.config.ts`, `vitest.setup.ts`). The web app
configures its own `DATABASE_URL` and passes it to `createClient`.

## Testing (Rule VI non-HTTP test pattern)

The database is a non-HTTP boundary, so this package's suites run against a
**real disposable Postgres** instead of mocks — MSW does not apply here and
no fake database driver is permitted. `test:unit` is a documented no-op
(all code here touches the database); `test:integration` carries the
package's 90% floors.

```bash
docker run -d --name tms-test-postgres \
  -e POSTGRES_USER=tms -e POSTGRES_PASSWORD=tms -e POSTGRES_DB=tms_test \
  -p 127.0.0.1:5433:5432 postgres:17-alpine
# apply migrations (same files the compose migrate service runs):
docker exec -i tms-test-postgres psql -U tms -d tms_test -v ON_ERROR_STOP=1 -q \
  -c "CREATE TABLE IF NOT EXISTS _migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());"
docker exec -i tms-test-postgres psql -U tms -d tms_test -v ON_ERROR_STOP=1 -q \
  --single-transaction < migrations/0000_initial.sql
docker exec -i tms-test-postgres psql -U tms -d tms_test -q \
  -c "INSERT INTO _migrations(name) VALUES ('0000_initial') ON CONFLICT DO NOTHING;"
cp .env.example .env   # points at localhost:5433
pnpm test:integration
```

CI provides the same database as a `postgres:17` service container (T003).

## Coverage exclusions (declared per Rule VI)

- `src/env.ts` — tooling-only configuration parsing.
- `src/schema/**` — declarative DDL: drizzle-kit generates the SQL from it,
  the migration runs against the live test database, and `schema.test.ts`
  proves the constraints behave (singletons, the 20 MB cap, the
  never-public original, the composite blob FK).
