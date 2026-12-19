# Implementation Plan: Author Website — Initial Implementation

**Branch**: `jamesloganclark/jam-6-feature-initial-implementation` | **Date**: 2026-12-08 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/jamesloganclark/jam-6-feature-initial-implementation/spec.md`, the
[ERD](https://app.notion.com/p/ERD-42d97e18021c8197b7d5ed8c28e420a2) (spec wins on conflicts; see the spec's
*Deviations from the ERD*), and the shared rules in `.claude/rules/`.

## Summary

Build the author website for Dad's book as a pnpm monorepo: a public Home
page that sells the current book and an About page with the full biography,
both server-rendered for link previews, per-request launch gating, and
first-paint performance (Constitution Amendment A); plus an admin panel in
the same app through which every piece of site content is editable. One
deployable (`@tms/web`, React Router framework mode with `ssr: true`) backed
by one PostgreSQL instance that holds all durable state including photo
bytes; seeding and recovery are one-shot CLI actions; everything ships as a
Docker compose stack per Rule VII. Technology choices and the reasoning
behind them are in [research.md](research.md) (R1–R17).

## Technical Context

**Language/Version**: TypeScript (strict) on Node 22; React 19

**Primary Dependencies**: React Router ≥ 7.9 (framework mode, `@react-router/dev`,
`@react-router/fs-routes`, `ssr: true` per Amendment A, `future.v8_middleware`
for route-guard middleware — R17), `@react-router/express` + Express (the
server entry: load context, request-body limits — R17), Vite, esbuild
(bundles the server entry, the image worker, and the CLIs — R13), Tailwind CSS
v4 + shadcn/ui primitives, TipTap (rich text, ProseMirror JSON), Drizzle ORM
+ postgres-js, Zod, `@node-rs/argon2`, `sharp` + `libheif-js` (WASM
libheif, run in a per-job image worker process — R8), `@remix-run/multipart-parser`
(streaming multipart with limits), Biome, Vitest + `@vitest/coverage-v8`,
Storybook 9 (+ Vitest addon), MSW, Playwright, Husky

**Storage**: PostgreSQL 17 — sole durable store: content singletons, admin
accounts, sessions, throttle counters, photos (originals + derivatives as
`bytea` in a dedicated `photo_blob` table, apart from photo metadata). See
research R3; schema in [data-model.md](data-model.md)

**Testing**: Rule VI stack — Vitest unit/integration (90% floors), Storybook
five visual modes (single dark theme per Amendment B), Playwright E2E in
`src/apps/web-e2e` against the compose stack (`E2E_TARGET`). No services →
no supertest/artillery packages

**Target Platform**: Linux containers; local = repo-root
`docker-compose.yml`; production = any Docker host the owner picks (R1)

**Project Type**: Web application — one SSR app + repository package + libs
(R2); no separate backend service, no GraphQL

**Performance Goals**: SC-007 hero visible ≤ 2.5 s p75 on mid-range phone
over 4G (SSR, content-hashed immutable images, LCP-first hero markup,
minimal public-route JS, image processing off the event loop; measured by
a throttled nightly Playwright `perf` project, R16); SC-003 content
changes visible within 1 min (per-request reads, `no-cache` anonymous HTML
that is still back/forward-cache eligible)

**Constraints**: FR-021 throttle parameters (10 s cap; 100/150/250 hourly
source caps) persisted in Postgres, sources derived per `TRUST_PROXY` hop
count with IPv4-mapped normalization (R7); FR-016b 20 MB uploads with HEIC
conversion inside container resources (header-checked pixel caps that
cover HEIF grids and tiles, a per-job image worker process whose memory is
returned after each job and which an out-of-memory kills instead of the
site, upload bytes handed to it as temp files rather than over IPC, a
per-job timeout and a shutdown drain, a CI-measured memory budget for both
processes, ≥ 1 GB container memory — R8);
request bodies capped before parsing
(21 MB upload / 256 KB otherwise — R17); FR-014/SC-005 single HTTP surface,
guarded by route middleware on every document, `.data`, action, and
resource request (R17); WCAG 2.2 AA (FR-010a–c)

**Scale/Scope**: one book, one author, a handful of admins, tens of photos;
2 public pages + admin panel; 8 workspace packages

## Constitution Check

*Constitution v1.0.0 (ratified with this PR, encoding the shared rules).*

| Gate | Status |
|---|---|
| I–II Formatting/Linting (Biome, single root `biome.json`) | PASS — planned at workspace root; CI + Husky enforce |
| III Type safety (`strict`, no `any`) | PASS — all packages extend a strict base tsconfig |
| IV Naming & layout (kebab-case, `@tms/*`, `__tests/`/`__stories/`) | PASS — structure below follows it |
| V Verification before merge (7 gates + Husky) | PASS — CI workflow + pre-commit hook are tasks (R16); stack-level: functional PRs may fail only missing-test gates per `pr-conventions.md` |
| VI Testing discipline (3 layers, 5 visual modes, 90% floors, viewport catalogue) | PASS — `src/libs/storybook` owns viewports/helpers (R12); **theme matrix adapted by Amendment B** (one dark theme → one theme per viewport category) |
| VII Containerized deployment (per-package Dockerfile + compose, root include index) | PASS — chosen over the ERD's Vercel hosting (R1); `web` Dockerfile + compose, postgres owned by `main-postgres` compose, root `docker-compose.yml` is includes-only |
| VIII Env discipline (`env.ts` + `.env.example` + `env:check`) | PASS with recorded deviation — `web` and `main-postgres` own env schemas; the seed/recover CLIs read their variables outside `env.ts` by design (R13, FR-018a; justified in Complexity Tracking) |
| Repository structure (8 categories, depth rule, dependency direction) | PASS with note — app consumes `repositories` and `libs` directly in server code; the recommended chain routes repositories through `features`, but `features` is for reusable cross-app slices and this is a single-app repo. Direction remains acyclic and `libs` imports nothing. Recorded in Complexity Tracking |
| Tooling standards (Vite+React, React Router framework mode, Zod, Argon2id, …) | PASS — `ssr: true` deviation is Amendment A; jose not needed (no JWTs, R5); GraphQL rules dormant (no GraphQL) |
| React rules (MVC-FC, routing, pages/routes split) | PASS with recorded deviation — admin and public screens are `src/pages/*` + `src/routes/*`; pages routing-agnostic; MVC-FC roles inside the app and `src/components/react`. The app tree adds `views/` (site chrome), `server/`, `cli/`, and `test-support/` beside `pages/`+`routes/` (see Complexity Tracking) |
| Redux/RTK rules | Dormant — no Redux; server state via loaders/actions |
| Figma sync | Dormant — no Figma project yet; manifests/`figma:check` deferred until the first sync per `figma-storybook.md` §11 |

**Post-design re-check**: no new violations introduced by Phase 1 design;
the two amendments (A: SSR for `@tms/web`; B: single-theme visual matrix)
are ratified in the constitution shipped in this PR and recorded below.

## Project Structure

### Documentation (this feature)

```text
specs/jamesloganclark/jam-6-feature-initial-implementation/
├── spec.md              # Feature spec (PR #1)
├── plan.md              # This file
├── research.md          # Phase 0 — decisions R1–R17
├── data-model.md        # Phase 1 — entities, constraints, transitions
├── quickstart.md        # Phase 1 — end-to-end validation guide
├── contracts/
│   ├── http.md          # The app's full HTTP surface
│   └── ops-cli.md       # seed/recover one-shots + runbook contract
├── checklists/
│   └── requirements.md  # Spec quality checklist (PR #1)
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
src/
├── apps/
│   ├── web/                      # @tms/web — the single deployable (R2)
│   │   ├── Dockerfile            # multi-stage; runtime runs the RR server build
│   │   ├── docker-compose.yml    # web service (+ one-shot migrate dependency)
│   │   ├── react-router.config.ts  # ssr: true (Amendment A), appDirectory "src"
│   │   ├── .env.example / src/env.ts
│   │   └── src/
│   │       ├── routes/           # file-convention URLs (contracts/http.md)
│   │       ├── pages/            # home/, about/, holding/, admin-*/ (routing-agnostic)
│   │       ├── views/            # site chrome (header/footer) rendered by _site.tsx
│   │       ├── server/           # main.ts (Express entry: load context, body limits),
│   │       │                     #   middleware guards, session, throttle wiring,
│   │       │                     #   image responses, headers
│   │       ├── cli/              # seed.ts, recover.ts (contracts/ops-cli.md)
│   │       ├── root.tsx / routes.ts
│   │       └── test-support/     # visualStories.ts, fixtures
│   └── web-e2e/                  # @tms/web-e2e — Playwright, E2E_TARGET contract
├── components/
│   └── react/                    # @tms/components-react — shadcn-derived primitives
├── libs/
│   ├── domain/                   # @tms/domain — pure logic: link/email validation,
│   │                             #   password policy + breached list, launch gate,
│   │                             #   rich-text schema/renderer, throttle policy math
│   ├── images/                   # @tms/images — sniff/convert/strip/resize pipeline (R8)
│   └── storybook/                # @tms/storybook — ./viewports + ./visual helpers (R12)
├── repositories/
│   └── main-postgres/            # @tms/main-postgres — Drizzle schema, migrations,
│       │                         #   typed repo functions, transactional invariants (R15)
│       └── docker-compose.yml    # owns the postgres service + volume (+ migrate one-shot)
└── styles/
    └── tailwind/                 # @tms/styles-tailwind — tokens, single dark theme (B)

docker-compose.yml                # include: index only (Rule VII)
biome.json, tsconfig.base.json, vitest.base.ts, .husky/
.github/workflows/ci.yml          # Rule V gates + compose E2E (R16)
docs/runbooks/no-admin-accounts.md  # FR-018e (implement phase)
```

**Structure Decision**: Single-app web application. `@tms/web` is the only
deployable; `@tms/main-postgres` owns all DB code and the postgres compose
service; pure logic lives in `libs` so the 90% unit-coverage floor lands on
framework-free code; `components/react` + `styles/tailwind` +
`libs/storybook` carry the rule-mandated UI/testing infrastructure. No
`services/`, `features/`, or `infra/` packages are created — empty
categories are not scaffolded.

## Complexity Tracking

| Violation / deviation | Why needed | Simpler alternative rejected because |
|---|---|---|
| `ssr: true` for `@tms/web` (vs `tooling-standards.md`/`react-routing.md` `ssr: false`) — **Amendment A**, `.claude/rules/server-rendering.md` | FR-011b share tags without JS, FR-011c/FR-014a per-request holding/503/admin gating, SC-007 2.5 s hero | SPA can't put meta in served HTML; prerendering needs rebuild+redeploy per save inside the SC-003 minute plus request-time gating anyway (spec: *Constraints from the shared rules*) |
| Visual stories in one theme (vs Rule VI "both themes") — **Amendment B**, `.claude/rules/theming.md` | FR-010 mandates a single dark theme; a light theme doesn't exist to screenshot | Shipping unused light tokens just to satisfy the matrix tests a theme no visitor can reach |
| App imports `repositories`/`libs` directly in server code (dependency-direction *recommendation* routes repositories through `features`) | Loaders/actions are the app's server surface (Amendment A); a `features` package is for reusable cross-app slices and there is one app | A pass-through `@tms/features` layer adds a package, its test/coverage surface, and no reuse; direction stays acyclic |
| Photo bytes in PostgreSQL (no object storage) | FR-016 transactional delete-all-versions, FR-019a races, SC-009 durability in one store; site-scale data (R3) | S3/MinIO adds a second stateful service and cross-store delete consistency; repository layer isolates a later migration if media outgrows this |
| App-internal layout extends `pages/` + `routes/` + `root.tsx` with `views/` (header/footer chrome rendered by the `_site.tsx` layout route), `server/` (session/throttle/store-health plumbing), `cli/` (seed/recover), `test-support/` (`react-routing.md` §2, `react-mvc-fc.md` app layout) | Amendment A gives this app a server side the SPA-era layout never contemplated, and chrome shared by every page belongs to the layout route, not to any one page; `test-support/visualStories.ts` is the location `figma-storybook.md` itself names | Forcing chrome into a pseudo-page or `server/`/`cli/` code into `pages/` would break the layout rule's own invariant ("`ls src/pages/` answers what the app contains") worse than documented sibling directories do |
| Stateful E2E projects (the US4 admin-content and US5 accounts projects, which reset and seed the database) run only when `E2E_TARGET=local` and are skipped for remote targets (Rule VI: "the same test suite MUST run unchanged against both targets") | Their DB fixtures reset content and clear `launched`; pointed at staging or production they would take a live site down and erase its content. The fixtures run SQL **inside the local compose project** (`docker compose exec -T postgres psql`) and the seed CLI via `docker compose run`, so `@tms/web-e2e` reads no `DATABASE_URL` and Postgres publishes no host port; the read-only public suites (US1–US3) run unchanged against both targets | A remote-capable reset would need a database credential in the E2E harness and a destructive endpoint or CLI in the production image; skipping stateful projects remotely is the only way to keep a remote run non-destructive |
| Seed/recover CLIs read `SEED_*`/`RECOVER_*` via `process.env` in their entrypoints, outside `env.ts` (Rule VIII deviation) | FR-018a requires that the **server** never read these values, so leftover seed credentials are inert; putting them in the web app's Zod schema would make them server configuration (parsed at every boot, present in `.env.example`, required or defaulted) | Adding them to `env.ts` as optional fields still has the server parse secrets it must never consume, and `env:check` would force them into `.env.example`; the reads stay confined to the two one-shot CLI entrypoints, which is the sanctioned loader-style exception's shape. The same row covers `@tms/web-e2e` reading `E2E_TARGET` directly in `playwright.config.ts`: Rule VI's E2E contract mandates exactly that env var as the runtime switch, the package is a test harness with no runtime of its own, and its `env:check` stays a no-op |
| The root `dev` script runs the root compose include index directly (`docker compose up --build`), and `@tms/web`'s `dev` runs that same index (`docker compose -f ../../../docker-compose.yml up --build web`). The shared rule has the root flow fan out through `pnpm -r run dev` to each app's `dev`, and each `dev` start its own per-package compose file (`development-workflow.md`, lines 42–51) | `web` has `depends_on` on `postgres` and `migrate`, which `@tms/main-postgres`'s compose file defines. A per-package `docker compose up` loads only `web`'s file and fails with `depends on undefined service "postgres"`. The include index merges every package into one project, with one `tms-postgres-data` volume. The E2E fixtures and CI use that same project | `pnpm -r --parallel run dev` runs each app's compose file as its own project. They can't resolve cross-package `depends_on`, and they can't share one stack. Duplicating `postgres`/`migrate` into `web`'s compose file would break Rule VII's single-owner rule for supporting infrastructure |
| ERD's Next.js + Payload + Vercel + SQLite stack not used | Spec Deviations 1–5 override the ERD; shared rules forbid the Next.js router; Rule VII requires containers; ERD's own Open Questions concede the SQLite design loses edits | Following the ERD verbatim would break FR-013/FR-013a/FR-018c/FR-019a/SC-003/SC-009 and two non-negotiable rules |

## Owner decisions this plan locks in (flagged in the PR)

The spec's unconfirmed review defaults are carried as working defaults; two
items the spec reserved for the owner are resolved by this plan and need
their sign-off with this PR: **(1)** Amendment A (server rendering for
`@tms/web`); **(2)** containerized hosting instead of the ERD's Vercel (no
amendment needed — it is the rule-compliant path — but it changes where the
site runs and makes "platform limits" our own container's). Additionally:
**no CDN initially**, so the spec's optional "purge CDN copies" machinery is
out of scope until a CDN exists (R9) — image responses are
`Cache-Control: private`, so shared caches (ISP/corporate proxies, or a CDN
switched on later) never hold copies and visitors' browsers are the only
external ones; adding a CDN later means revisiting that header together
with a purge story. HEIC stays accepted-and-converted via WASM libheif
(R8), now with: Display P3 → sRGB colour conversion (FR-016e), any other
HEIC colour space refused with an "export as JPEG" message, decoding in
a per-job image worker process, and header-checked size limits the spec
doesn't name — **64 MP for HEIC/HEIF and AVIF, and 210 MP for other formats** (above
current phone and camera output, so FR-016b holds; a single, non-grid HEIC
picture is held to HEVC's own maximum of 35.6 MP; cameras and phones
switch to grids below that, but desktop-converted HEICs above it, and
lossless 4:4:4 HEICs, are refused with an "export it as JPEG" message) — plus a **≥ 1 GB
container memory** requirement. The HEIF cap and the memory floor are a
pair: 64 MP fits the ≥ 1 GB floor (CI measures the image process's peak
against a 700 MB budget for both HEIC shapes, plus the main process's
share across the photo's database write; if a fixture with a transparent
background can't fit, transparent HEICs above a measured size are refused
with an "export it smaller, or as WebP" message); keeping 100 MP would need a
≥ 2 GB container. The working default is 64 MP with 1 GB. The **seeded
password does not expire** (spec-literal:
FR-018d's 72 h rule lists another admin, recovery, and storage, not
seeding; it must still be replaced at first sign-in) — if the owner wants
the stricter "seed expires in 72 h too", that is a one-line change, but it
means a developer re-runs `recover` whenever first sign-in slips past
three days (R13). Admin sessions get a **30-day absolute lifetime**
(data-model.md `session.expires_at` — the spec is silent on how long a
signed-in session, and therefore a stolen cookie, stays valid; shorten it if
the owner prefers).
