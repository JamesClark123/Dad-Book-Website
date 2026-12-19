# @tms/web

The author site and its admin panel: one server-rendered React Router app
(`ssr: true` per Constitution Amendment A, `.claude/rules/server-rendering.md`)
with route middleware guards (research R17), bundled to a single Node
runtime image.

## Environment (Rule VIII)

`.env` is loaded by `dotenv` at each entrypoint (`src/server/main.ts`, the
CLIs, the Vitest setup) before `src/env.ts` parses `process.env` — the
documented loader choice. Variables: see `.env.example`.

**Recorded deviations**: the seed/recover CLIs read `SEED_ADMIN_*` /
`RECOVER_*` and `DATABASE_URL` directly (`src/cli/support.ts`) — those
variables are deliberately NOT in `env.ts`, because the server process must
never read them (FR-018a; research R13).

## Build

`pnpm build` = `react-router build` (client + server builds) + an esbuild
step (`scripts/bundle.mjs`) emitting `dist/main.js`, `dist/images-worker.js`
(the forked child entry, `@tms/images`' `worker-main.ts`), `dist/cli/{seed,
recover,images-selftest}.js`, and `dist/runtime-package.json` (the external
native deps and their installed versions). The build fails if `public/`
contains `favicon.ico` or `robots.txt` — both are routes (research R17).

The Docker image (`Dockerfile`) pins its base image by digest, takes its
runtime `node_modules` from the committed lockfile with
`pnpm --filter @tms/web deploy --prod`, and runs as the unprivileged `node`
user; the only path the server writes is the image pool's job root under
`/tmp`.

## Testing (Rule VI)

Three Vitest surfaces, each with the 90% floors on the files it owns:

- `test:unit` (`vitest.config.ts`) — the pure server modules and page
  components in node env. The repository boundary is NOT mocked ad hoc:
  modules that need the database are tested in the integration suite
  instead (the `@tms/main-postgres` non-HTTP pattern).
- `test:integration` (`vitest.integration.config.ts`) — guards, gate, store
  health, content readers, and route loaders against a real test Postgres
  (`.env`'s `DATABASE_URL`; the same disposable container the
  `main-postgres` suite uses). No HTTP boundary is crossed, so MSW does not
  apply.
- `server/app.ts` is covered by the integration suite through the real
  `@react-router/express` handler around a stub server build
  (`server/__tests/app.int.test.ts`).
- Process entries (`server/main.ts`, `entry.server.tsx`, `root.tsx`, the
  CLIs) are excluded from both coverage scopes: they are exercised by the
  compose boot (healthcheck on `/healthz`), the `images-selftest` CLI in
  CI, and the `@tms/web-e2e` Playwright suite.

## Run locally (Rule VII)

Every command below runs from this package's directory. `web` depends on
`postgres` and `migrate`, which `@tms/main-postgres`'s compose file defines,
so a command that loads only this package's compose file fails with
`depends on undefined service "postgres"`. Every command therefore loads the
repo-root include index. `pnpm dev` at the repo root starts the same stack.

```bash
pnpm dev          # docker compose -f ../../../docker-compose.yml up --build web
# then, once:
docker compose -f ../../../docker-compose.yml run --rm \
  -e SEED_ADMIN_EMAIL=you@example.com -e SEED_ADMIN_PASSWORD='…12+ chars…' \
  web node dist/cli/seed.js
```

## Deployment notes

- TLS terminates at a reverse proxy; set `TRUST_PROXY` to the hop count and
  `PUBLIC_ORIGIN` to the canonical origin, and 301 every other host to it.
  The server treats every request as addressed to `PUBLIC_ORIGIN` (React
  Router's action CSRF check compares `Origin` with it), so it does not
  depend on the proxy forwarding `Host` or the scheme; forwarding them is
  still good practice (nginx: `proxy_set_header Host $host;` and
  `proxy_set_header X-Forwarded-Proto $scheme;`).
- Keep-alive: the server's idle keep-alive timeout is 65 s (headers 66 s),
  above nginx's 60 s upstream default; keep the proxy's upstream
  `keepalive_timeout` below 65 s, or idle sockets can be reused just as the
  server closes them (sporadic 502s).
- Uploads: leave request buffering on (nginx default,
  `proxy_request_buffering on;`) so a slow phone upload reaches the server
  at loopback speed. The server's `requestTimeout` is 10 minutes, which
  still allows a 21 MB body at ~36 KB/s if buffering is turned off.
- Compression: the server gzips HTML, JS, CSS and single-fetch `.data`
  responses itself (not images, which are already compressed). A proxy
  that also compresses must pass `Content-Encoding` through rather than
  double-encode; nothing else is required.
- Optional proxy hardening the contract doesn't require: HSTS and
  `Permissions-Policy`.
- The proxy's request-body limit must allow ≥ 21 MB uploads (nginx:
  `client_max_body_size 21m;` and consider `error_page 413` stating the
  20 MB photo limit).
- The image worker process peaks near 800 MB on the largest accepted HEIC
  (measured; `@tms/images` limits.ts) — give the container ≥ 1 GB.
