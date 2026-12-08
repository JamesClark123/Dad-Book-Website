# Tasks: Author Website — Initial Implementation

**Input**: Design documents from `specs/jamesloganclark/jam-6-feature-initial-implementation/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R17), data-model.md, contracts/http.md, contracts/ops-cli.md, quickstart.md

**Tests**: Included — Rule VI (`testing-discipline.md`) and Constitution
Principle VI make the three test layers and 90% coverage floors mandatory,
and the spec's success criteria (SC-004, SC-005, SC-008, SC-009) are
test-shaped. Per `pr-conventions.md`, the implement phase delivers each
story's functional tasks in stacked functional PRs (≤ 400 changed lines
each) with the test/story/docs tasks in the non-functional PR on top; the
Rule V gates must pass on each **stack**, not each functional PR alone.
Every package's own unit/integration tests are tasks **in the phase that
creates the package** (T013a, T013b, T019a, T028a for Phase 2), so each
stack — the MVP stack included — meets the 90% floors on everything it
ships; later stories add only route/action-level tests.

**Organization**: Grouped by user story so each story is an independently
testable increment. US1–US3 are testable before the admin panel exists by
seeding content rows directly through `@tms/main-postgres` test fixtures
(integration tests) and SQL fixtures run inside the local compose project
(E2E, T028).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallelizable (different files, no dependency on an incomplete task)
- Constrained fields cite their canonical definition in
  [data-model.md](data-model.md) as `data-model.md: Entity.field`.
- IDs with a letter suffix (T012a, T013a, …) were inserted during PR #2's
  review so the existing IDs, and the review threads that cite them, stay
  stable.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Workspace tooling every package inherits.

- [ ] T001 Workspace tooling at repo root: `biome.json` (formatter+linter, scanner ignores for `dist/`, `.react-router/`, generated files), `tsconfig.base.json` (`"strict": true`), shared Vitest base config `vitest.base.ts` (provider v8, 90/90/90/90 thresholds), and root `package.json` script wiring per `development-workflow.md`
- [ ] T002 Husky at the workspace root: `prepare` script, `.husky/pre-commit` running `pnpm -r run format:check && pnpm -r run lint && pnpm -r run typecheck && pnpm -r run test:unit && pnpm -r run env:check` (Rule V)
- [ ] T003 [P] CI workflows (research R16): `.github/workflows/ci.yml` runs Rule V gates 1–5 and 7, then `docker compose build`, a CLI-bundle smoke step (`docker compose run --rm web node dist/cli/seed.js` with no seed variables must exit **2**, research R13), and `E2E_TARGET=local pnpm -r run test:e2e` excluding the `perf` project; `.github/workflows/perf.yml` runs the `perf` Playwright project (T034a) nightly and on `workflow_dispatch` against the local compose build — SC-007 is measured there, not gated per PR
- [ ] T004 [P] Root `docker-compose.yml` as an `include:`-only index referencing `src/repositories/main-postgres/docker-compose.yml` and `src/apps/web/docker-compose.yml` (Rule VII)
- [ ] T005 [P] `@tms/styles-tailwind` package in `src/styles/tailwind/`: Tailwind v4 setup and the single dark black-and-gold token set on `:root` in oklch with `@theme inline` mapping (FR-010, `.claude/rules/theming.md`); no light mode, no `prefers-color-scheme` branching; WCAG 2.2 AA contrast documented per token pair (FR-010a)
- [ ] T006 [P] `@tms/storybook` package in `src/libs/storybook/`: `./viewports` catalogue (mobile 390×844, tablet 768×1024, desktop 1440×900) with `viewportParameters(...)`, and `./visual` helpers `expectVisualMatch`/`expectSnapshotMatch` + `visualRegression(...)` (research R12, `testing-discipline.md` Viewport coverage)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Domain logic, schema, pipeline, primitives, and the app shell
every story builds on — **with their tests**. No story work before this
completes.

### `@tms/domain` (`src/libs/domain/`)

- [ ] T007 [P] Link validation in `src/libs/domain/src/links.ts`: absolute-`https://`-only for retailer/social/newsletter values (data-model.md: book.retailer_links, site_settings.social_links, site_settings.newsletter_url); bio-link kinds `https://` / single-address parameterless `mailto:` / same-site paths `/`, `/about`, `/#buy`; refuse `//…`, `/\…`, `http://` with the `https://` suggestion (FR-017a)
- [ ] T008 [P] Email validation + normalization in `src/libs/domain/src/email.ts` (data-model.md: site_settings.contact_email, admin_account.email; FR-017b)
- [ ] T009 [P] Password policy in `src/libs/domain/src/passwords.ts`: ≥ 12 chars + bundled top-100k breached list asset (research R6) (FR-018d)
- [ ] T010 [P] Rich-text document schema, whitespace-empty check, and allowlist HTML renderer in `src/libs/domain/src/rich-text/` for the two bio shapes (data-model.md: author_profile.short_bio, author_profile.full_bio; research R10); link marks validated via T007
- [ ] T011 [P] Launch gate + clear-protection rules in `src/libs/domain/src/launch.ts` (data-model.md: site_settings.launched, site_settings.launched_once, and the Launch gate rule; FR-011c, FR-011d), plus the take-offline phrase check (`take the site offline`, trimmed, case-insensitive; research R14)
- [ ] T012 [P] Throttle policy math in `src/libs/domain/src/throttle.ts`: consecutive-failure delay schedule 1→2→4→8→10 s cap, hourly source caps 100 (IPv4//64), 150 (/56), 250 (/48), manual-retry tolerance, and bucket derivation from a normalized address — port/brackets stripped, IPv4-mapped/compatible IPv6 (`::ffff:a.b.c.d`, `::ffff:0:a.b.c.d`) collapsed to `ip4:a.b.c.d`, IPv6 expanded before the /64, /56, /48 prefixes (data-model.md: email_throttle.consecutive_failures, email_throttle.not_before, source_throttle.bucket; FR-021; research R7)
- [ ] T012a [P] Per-field change detection in `src/libs/domain/src/changed-fields.ts`: canonical-JSON SHA-256 field hashes and `changedFields(submitted, originalHashes)` returning only the fields whose submitted value differs from the `orig_<field>` the form loaded (FR-013b; research R15; data-model.md Per-field saves)
- [ ] T013a [P] Unit tests for `@tms/domain` (T007–T012a) in `src/libs/domain/src/__tests/`: link-validation matrix; email normalization; password policy, including an assertion that `password1234` (quickstart §2's example) is ≥ 12 chars **and** in the bundled list; rich-text schema/renderer and link safety; launch gate, clear-protection, and the take-offline phrase; throttle edges (delay schedule, caps, manual-retry tolerance, IPv6 buckets, and the mapped forms `::ffff:203.0.113.7` / `::ffff:0:203.0.113.7` landing in `ip4:203.0.113.7`); `changedFields` (unchanged full-form post writes nothing; a stale tab's untouched field isn't written) — 90% floors

### `@tms/images` (`src/libs/images/`)

- [ ] T013 Image pipeline in `src/libs/images/src/` per research R8: magic-byte sniffing against the allowlist and the 20 MB cap (data-model.md: photo.original_content_type, photo.original_size_bytes; FR-016b/c); **header-only dimension check before any decode** — HEIC/HEIF `ispe` ≤ 100 MP, `sharp().metadata()` ≤ 210 MP, plus sharp `limitInputPixels` — refused with a message naming the limit; HEIC/HEIF pixels via `libheif-js` (transformations applied on decode, so **no** EXIF re-rotation for HEIC) with the colour profile read from the primary item's `colr` property by an ISOBMFF box walker — sRGB passed through, Display P3 converted to sRGB on the decoded RGBA (linearize, D65 P3→sRGB matrix, clip, re-encode), any other colour space refused with the "export as JPEG" message (FR-016e); a dedicated ICO branch that bypasses sharp's decoder, caps 16 frames of ≤ 256×256, and decodes **every** frame (PNG frames via sharp, BMP/DIB frames by our own 1/4/8/24/32-bpp + AND-mask decoder) and re-encodes each as a fresh PNG frame, so no ancillary chunk (`eXIf`, `tEXt`/`iTXt`/`zTXt`, `tIME`) or trailing data survives; for everything else EXIF orientation applied, metadata stripped, converted to sRGB; oriented width/height reported (data-model.md: photo.width); derivative set `w320` at min(width, 320) + larger WebP rungs ≤ source width + `jpeg1440` at min(width, 1440) + the 1200×630 `share` image **letterboxed (`fit: 'contain'`) on a caller-supplied background colour**, only for sources ≥ 320 px wide; a 64×64 PNG icon generator invoked lazily when a raster photo is selected as the site icon (data-model.md: photo_version.variant); the whole run executes in a `worker_threads` pool (`src/libs/images/src/pool.ts`, concurrency 1 by default, max 2, bounded queue of 4 → a typed "busy" refusal, worker `resourceLimits`)
- [ ] T013b [P] Unit tests for `@tms/images` (T013) in `src/libs/images/src/__tests/` with checked-in fixtures (each fixture's provenance documented in the test file): a real iPhone portrait HEIC — upright after processing (not double-rotated), no GPS/EXIF in any variant via raw EXIF scan; a Display P3 swatch HEIC — sampled patches match their expected sRGB values within ΔE2000 ≤ 2, and an sRGB HEIC passes through unchanged; a BT.2020 HEIC is refused with the colour message; an ICO whose PNG frame carries `eXIf` + `tEXt` — the `icon` variant contains no ancillary chunk, and a BMP-frame ICO is rebuilt from pixels; header-declared oversize (HEIF and PNG) refused **without** decoding; a 4000×300 image rotated 90° measures 300 wide; a 180×180 PNG is accepted with `w320` emitted at 180 px and no `share`; a 2:3 fixture's share image contains the whole source (letterbox bars present, content aspect preserved); pool concurrency and full-queue "busy" refusal — 90% floors

### `@tms/main-postgres` (`src/repositories/main-postgres/`)

- [ ] T014 Package scaffold with Drizzle + postgres-js + drizzle-kit, `src/env.ts` (Zod: `DATABASE_URL`) + `.env.example` + `env:check` (Rule VIII), and `docker-compose.yml` owning the `postgres` service (no host port published — the E2E fixtures reach it with `docker compose exec`, T028), named volume, healthcheck, and one-shot `migrate` service (Rule VII, research R4)
- [ ] T015 Drizzle schema + initial migration in `src/repositories/main-postgres/src/schema/`: all ten tables with every constraint from data-model.md (singleton `check (id = 1)` on book/author_profile/site_settings; data-model.md: photo.status enum — no `removing` state —, photo.width, photo.height, photo_version.is_public, photo_version.content_hash, photo_blob.bytes in its own table keyed (photo_id, variant) with a cascading FK to photo_version, admin_account.password_self_set, admin_account.must_change_password, admin_account.temp_password_set_at, session.token_hash, session.expires_at, source_throttle.window_start, source_throttle.blocked_until); scalar photo-reference columns are FKs `ON DELETE RESTRICT`
- [ ] T016 Content repository functions in `src/repositories/main-postgres/src/content.ts`: read/patch for the three singletons with per-field column updates taking only the fields T012a reports changed (FR-013b; data-model.md: book.retailer_links and author_profile.about_photos as single jsonb fields), photo-reference locking on save (`FOR SHARE`, then re-check that **every** referenced row came back and is `ready` with the use's alt-text and width ≥ 320 requirements — the jsonb `about_photos` list has no FK, so zero rows means "removed concurrently" and the save is refused naming the photo; data-model.md In-use check), and the launch-gate/clear-protection checks from T011 inside the save transaction (FR-011d, FR-019a)
- [ ] T017 [P] Account + session repository functions in `src/repositories/main-postgres/src/accounts.ts`: create/remove/set-password with `FOR UPDATE` last-admin recount (data-model.md: admin_account invariant; FR-019, FR-019a), session create/validate/prune by `token_hash`/`expires_at`, same-transaction session termination on remove/set-password (FR-018c), 72 h temp-password expiry check applied only when `temp_password_set_at` is set — seeded passwords don't expire (data-model.md: admin_account.temp_password_set_at)
- [ ] T018 [P] Throttle repository functions in `src/repositories/main-postgres/src/throttle.ts`: upsert/check for email delay and source windows using T012's policy; counts are rows so they survive restarts (FR-021); an "expired temporary password" outcome neither increments nor clears the email row and leaves source counts unchanged (contracts/http.md sign-in)
- [ ] T019 [P] Photo repository functions in `src/repositories/main-postgres/src/photos.ts`: commit the `processing` row before the pipeline runs; one transaction that inserts every version + blob and flips `processing → ready` **conditionally** (`WHERE status = 'processing'`; zero rows → roll back, no bytes stored); the 15-minute staleness sweep turning abandoned `processing` rows into removable `failed_upload`; removal as **one** transaction (`FOR UPDATE`, in-use check, `DELETE FROM photo` cascading to versions and blobs) with `remove_failed` + error recorded by a separate transaction on failure and retry re-running the same removal; in-use lookup naming each referencing use (FR-016, FR-016a; data-model.md photo transitions); explicit column projection in every metadata query and `readVariantBytes(photoId, variant, contentHash)` as the **only** reader of `photo_blob` (data-model.md: photo_blob)
- [ ] T019a [P] Integration tests for `@tms/main-postgres` (T016–T019) against a test Postgres in `src/repositories/main-postgres/src/__tests/` (non-HTTP test pattern documented in the package README, Rule VI): per-field patches; the save-vs-removal race in both orders, including an `about_photos` reference to a concurrently removed photo; last-admin concurrency (two removals / mutual set-password race leaves one self-set admin, FR-019a); 72 h expiry and the seeded-password no-expiry case; throttle claim-then-verify under concurrent attempts and persistence across a new connection (FR-021); photo transitions — conditional `ready` loses to the sweep without storing bytes, removal is all-or-nothing, a forced delete failure records `remove_failed` and retry succeeds; metadata queries never select `photo_blob` (asserted via query logging) — 90% floors

### `@tms/components-react` (`src/components/react/`)

- [ ] T020 Package scaffold + vendored shadcn/ui primitives (Button, Input, Label, Textarea, Sheet, Dialog, AlertDialog, DropdownMenu as needed) in `src/components/react/src/ui/`, styled by `@tms/styles-tailwind` tokens only, each with the behaviour header comment per `react-mvc-fc.md`, **plus** unit tests and the five visual-mode stories per primitive in `src/components/react/src/ui/__tests/` and `__stories/` (`ALL_VIEWPORTS` set; Rule VI, 90% floors — research R11's "owned, tested, and storied")

### `@tms/web` shell (`src/apps/web/`)

- [ ] T021 App scaffold: `react-router.config.ts` (`ssr: true` per `.claude/rules/server-rendering.md`, `appDirectory: "src"`, `buildDirectory: "dist"`, `future.v8_middleware: true` — React Router ≥ 7.9; research R17), `src/routes.ts` via `flatRoutes({ ignoredRouteFiles })`, `src/root.tsx` (document shell, tokens; `<Scripts nonce>`/`<ScrollRestoration nonce>` from a nonce context provider), `src/entry.server.tsx` (passes the request's nonce to `<ServerRouter nonce>` and sets the CSP and other security headers per contracts/http.md Headers), typegen in `typecheck`, `.react-router/` gitignored (`react-routing.md`); the package `build` script runs `react-router build` then an esbuild step bundling `src/server/main.ts`, `src/cli/seed.ts`, `src/cli/recover.ts` to `dist/main.js`, `dist/cli/seed.js`, `dist/cli/recover.js` with `@tms/*` inlined and `sharp`, `@node-rs/argon2`, `libheif-js`, `postgres` external (research R13)
- [ ] T022 `src/apps/web/src/env.ts` (Zod: `DATABASE_URL`, `PORT`, `TRUST_PROXY` — a **required** non-negative integer hop count, no default (research R7) —, `PUBLIC_ORIGIN` for the CSRF origin check per contracts/http.md — sessions use unkeyed-hash opaque tokens per research R5, so no session secret exists) + `.env.example` (`TRUST_PROXY=0` with a comment explaining hop counts) + `env:check`; seed/recover variables deliberately excluded (research R13, FR-018a)
- [ ] T023 Session plumbing in `src/apps/web/src/server/session.ts` and guard middleware in `src/apps/web/src/server/guards.ts`: opaque-token HttpOnly SameSite=Lax cookie (`Secure` per `PUBLIC_ORIGIN` scheme, research R5), SHA-256 `token_hash` lookup; `requireAdmin` / `requireSessionAllowingPasswordChange` **middleware** that put the admin in router context, and `getAdmin(context)` that every admin loader/action calls and that throws when the middleware didn't run (FR-014, FR-018d; research R17); the CSRF `Origin`-header check against `PUBLIC_ORIGIN` as middleware on **every** mutation — admin actions, sign-in, and sign-out — refusing a missing `Origin` like a mismatched one (contracts/http.md)
- [ ] T023a Server entry `src/apps/web/src/server/main.ts` (research R17): Express + `@react-router/express` `createRequestHandler` over `dist/server/index.js`; `getLoadContext` returning a `RouterContextProvider` with the socket remote address and a per-request CSP nonce; request-body limits **before** routing — `POST /admin/photos/upload` ≤ 21 MB, everything else ≤ 256 KB, 413 on an oversize `Content-Length` without reading the body, and a byte-counting stream that aborts chunked bodies with 413 at the cap (contracts/http.md Request limits); static `dist/client` assets with long-lived caching
- [ ] T024 [P] Source-address derivation in `src/apps/web/src/server/source.ts` (research R7): `TRUST_PROXY = 0` → the socket address, every `X-Forwarded-For` ignored; `N ≥ 1` → all `X-Forwarded-For` headers joined and the entry **N from the right** taken (client-written entries to its left ignored); fewer than N entries → the socket address; then T012's normalization (IPv4-mapped → `ip4:`) feeding T012 buckets (FR-021)
- [ ] T025 Site gating as **route middleware** (research R17): store-health guard in `src/apps/web/src/server/store-health.ts` (store-load failure and zero-admin → thrown 503 rendered by the layout `ErrorBoundary` as the temporary-error page, with logged reason + store identity, FR-018f) and the launch/session gate in `src/apps/web/src/server/gate.ts`, both exported as `middleware` from the pathless layout route `src/apps/web/src/routes/_site.tsx` over the public pages; the gate stores its decision (`full` / `holding` / `unavailable`) in router context and, after `next()`, sets the document status, `Retry-After`, `X-Robots-Tag: noindex` (pre-first-launch only), and `Cache-Control` (`no-cache` for anonymous HTML, `private, no-store` for admin-rendered); `src/apps/web/src/server/public-content.ts` readers require a `FullViewGrant` (a branded type only the gate constructs, only for `full`), so a `_site` child loader without a grant returns `{ gated: true }` and reads nothing — hydration payloads and `.data`/`?_routes=` requests can carry no content the holding page doesn't show (FR-014a, FR-011c); the layout's `shouldRevalidate` always returns true; + `src/apps/web/src/pages/holding/` (`root.tsx` stays shell + providers per `react-routing.md` §4): coming-soon holding page with `noindex` before first launch, 503 + `Retry-After` after it (data-model.md: site_settings.launched_once; FR-011c); admins (completed-password-change sessions only) see full pages; `/healthz` route in `src/apps/web/src/routes/healthz.ts` returning 200 whenever server+DB+migrations are up, zero-admins state included (contracts/http.md)
- [ ] T026 `src/apps/web/Dockerfile` (multi-stage, pruned runtime, `CMD ["node", "dist/main.js"]`, no `.env` baked in) + `docker-compose.yml` (web service publishing its port on `127.0.0.1` only, healthcheck on `/healthz`, `depends_on` postgres healthy + migrate complete) + the package's `dev` script starting it via that compose file and a `test` alias of `test:unit` (`development-workflow.md`) (Rule VII)
- [ ] T027 Seed CLI in `src/apps/web/src/cli/seed.ts` per contracts/ops-cli.md: transactional empty-store precondition, FR-018d policy check via T009, creates admin (data-model.md: admin_account.must_change_password, admin_account.password_self_set; `temp_password_set_at` left NULL — the seeded password doesn't expire) + singleton content rows, exit codes 0/1/2 (FR-018a) — foundational because every later story's manual test needs an admin
- [ ] T028 [P] `@tms/web-e2e` scaffold in `src/apps/web-e2e/`: `playwright.config.ts` honoring `E2E_TARGET` (local compose build vs remote URL; read directly in the config per Rule VI's own contract — a recorded Rule VIII deviation, see plan.md Complexity Tracking), with the stateful projects (T056, T061) **skipped unless `E2E_TARGET=local`** and the `perf` project (T034a) excluded from the default run; a DB-fixture helper `src/apps/web-e2e/fixtures/local-db.ts` that throws unless `E2E_TARGET=local` and reaches the database **only through the local compose project** — SQL piped to `docker compose exec -T postgres psql`, the seed CLI via `docker compose run --rm web node dist/cli/seed.js` — so the harness reads no `DATABASE_URL`, Postgres publishes no host port, and a remote target can never be reset; a fixture build script that runs the checked-in fixture photos through `@tms/images` (devDependency) and emits the content-plus-photos SQL; a global setup in `src/apps/web-e2e/global-setup.ts` that, for local targets, seeds and then applies that SQL and sets `launched` **and** `launched_once` together (the only state the app itself can produce; data-model.md: site_settings.launched_once) — admin routes don't exist until Phase 6 — so the US1–US3 public-page suites run against a live site instead of the FR-018f 503 (remote targets are assumed launched with content and only read); no-op `test:unit`/`test:integration`/`env:check` scripts (`development-workflow.md`)
- [ ] T028a [P] Unit + integration tests for the `@tms/web` shell (T021–T027) in the owning directories' `__tests/`: source derivation matrix — spoofed left-most `X-Forwarded-For` ignored for hop counts 1 and 2, fewer entries than hops falls back to the socket, `TRUST_PROXY=0` ignores the header, mapped IPv4 normalized; body limits — oversize `Content-Length` gets 413 with the body unread, a chunked body is aborted at the cap, the upload route allows 21 MB; CSP header directives and the same nonce on `<ServerRouter>`, `<Scripts>`, and `<ScrollRestoration>`; origin check refuses a missing and a foreign `Origin` on sign-in, sign-out, and admin mutations; `getAdmin`/`getFullViewGrant` throw or return null without their middleware; store-health 503 and gate decisions/headers per contracts/http.md Global behavior; seed CLI preconditions and exit codes (empty-store refusal, policy refusal, missing env → 2, `temp_password_set_at` NULL) — 90% floors for the package as it stands

**Checkpoint**: compose stack boots; seeded admin can be created; `/` serves
the holding page; Phase 2's packages meet their 90% floors.

---

## Phase 3: User Story 1 — Discover and Buy the Book (P1) 🎯 MVP

**Goal**: Home page hero sells the book: cover, title, subtitle, blurb,
working retailer buttons.

**Independent Test**: Seed content fixtures, load `/`, verify hero content
and that each configured retailer button (and no other) opens its
destination separately (quickstart §4).

- [ ] T029 [US1] Public image resource route in `src/apps/web/src/routes/images.$photoId.$file.ts`: exports store-health `middleware` itself (a resource route has no UI parent to inherit it from; research R17), serves public variants via `readVariantBytes` by content hash with a per-request visibility check, `private, max-age=31536000, immutable` on hit / `no-store` 404 on refusal (data-model.md: photo_version.is_public, photo_version.content_hash; FR-011a, FR-014a; research R9); plus `src/apps/web/src/routes/[favicon.ico].ts` (same middleware and caching) serving the configured icon's `icon` variant (data-model.md: site_settings.site_icon_photo_id, photo_version.variant) or the bundled default, and `src/apps/web/src/routes/[robots.txt].ts` that always allows crawling — pre-first-launch de-indexing is the holding page's `noindex` meta/`X-Robots-Tag`, never a robots.txt disallow (FR-011c; contracts/http.md)
- [ ] T030 [P] [US1] Hero View + buy buttons in `src/apps/web/src/pages/home/views/hero-view.tsx`: cover with alt text as an eager `<img fetchpriority="high">` with `srcset`/`sizes` over the WebP rungs and explicit `width`/`height` (SC-007, no layout shift), title/subtitle/blurb, buttons only for configured links opening separately with screen-reader notice (data-model.md: book.retailer_links; FR-001, FR-002, FR-010b); no buy area when zero links (FR-002a)
- [ ] T031 [US1] Home page + route in `src/apps/web/src/pages/home/home-page.tsx` and `src/apps/web/src/routes/_site._index.tsx` (nested under T025's gating layout): loader obtains `getFullViewGrant(context)` and returns `{ gated: true }` without reading anything when there is none, otherwise reads the book via T025's grant-taking readers; `links` export preloads the hero cover (`<link rel="preload" as="image" imagesrcset imagesizes>`, SC-007); server-rendered title/description/OG+Twitter meta with FR-011b fallback chain (data-model.md: site_settings.home_title, site_settings.home_share_description, site_settings.home_share_photo_id); caching per T025 (`no-cache` anonymous, SC-003)
- [ ] T032 [P] [US1] Unit tests + the five visual-mode stories for the hero in `src/apps/web/src/pages/home/views/__tests/` and `__stories/` (three viewports × dark theme per `.claude/rules/theming.md`)
- [ ] T033 [P] [US1] Integration tests for the home loader + image route against test Postgres in `src/apps/web/src/routes/__tests/_site._index.test.ts` and `__tests/images.test.ts` (route-level via `createRoutesStub`), covering FR-011b fallbacks, FR-014a refusal caching, the `private` hit header, and the gated path — with a `holding`/`unavailable` decision or no gate in context, the loader returns `{ gated: true }` and performs no content read
- [ ] T034 [P] [US1] Playwright E2E in `src/apps/web-e2e/tests/buy-the-book.spec.ts`: SC-001 one-click retailer reach, no dead buttons, hero visible, and no CSP violations reported on `/` (`securitypolicyviolation` listener + console check) — read-only, so it runs unchanged against both targets
- [ ] T034a [P] [US1] SC-007 `perf` Playwright project in `src/apps/web-e2e/tests/perf/hero-lcp.spec.ts` (research R16): Chromium with CDP `Network.emulateNetworkConditions` (150 ms RTT, 1.6 Mbps down, 750 kbps up) and `Emulation.setCPUThrottlingRate(4)`, 10 cold loads of `/` reading the hero's LCP from a `PerformanceObserver`, p75 ≤ 2.5 s with one full-sample retry; run by T003's nightly/on-demand workflow, not the PR gate

**Checkpoint**: US1 independently deliverable.

---

## Phase 4: User Story 2 — Learn About the Author (P2)

**Goal**: Home author section + About page biography with photos.

**Independent Test**: Seed author fixtures; verify Home section, "Read
more" → `/about`, full bio + photos render; photo-less bio renders clean.

- [ ] T035 [P] [US2] Author section View in `src/apps/web/src/pages/home/views/author-section-view.tsx`: headshot, short bio (rendered via T010), "Read more" link (FR-003)
- [ ] T036 [US2] About page + route in `src/apps/web/src/pages/about/about-page.tsx` and `src/apps/web/src/routes/_site.about.tsx` (nested under T025's gating layout; loader returns `{ gated: true }` without a `FullViewGrant`, exactly as T031): full biography server-rendered from rich-text JSON, About photos alongside with captions/alt text, clean no-photo layout (data-model.md: author_profile.full_bio, author_profile.about_photos; FR-004, FR-005), FR-011b meta fallbacks (data-model.md: site_settings.about_title, site_settings.about_share_description, site_settings.about_share_photo_id)
- [ ] T037 [P] [US2] Unit tests + visual stories for author section and About page views in their `__tests/`/`__stories/` directories
- [ ] T038 [P] [US2] Integration test for the about route in `src/apps/web/src/routes/__tests/_site.about.test.ts` (gated path returns no biography, as T033); rich-text renderer link-safety cases (FR-017a kinds only)
- [ ] T039 [P] [US2] Playwright E2E in `src/apps/web-e2e/tests/about-the-author.spec.ts`: SC-002 two-interaction bio reach from Home

---

## Phase 5: User Story 3 — Navigate the Site on Any Device (P3)

**Goal**: Site-wide header/footer, responsive collapse, buy anchor, a11y.

**Independent Test**: Render any page at 390/768/1440 px; exercise every
header/footer link by mouse, touch, and keyboard (SC-004, SC-008).

- [ ] T040 [US3] Header View in `src/apps/web/src/views/site-header-view.tsx` (app-level `views/`, not `pages/` — `react-routing.md` §2 keeps `src/pages/` a flat list of real pages, and this chrome belongs to the `_site.tsx` layout): author name or logo linking Home (data-model.md: author_profile.name, site_settings.logo_photo_id; FR-006), nav links with "Buy the Book" hidden when no retailer links (FR-002a), Sheet-based mobile menu with focus trap/Escape/focus return (FR-007, FR-010b)
- [ ] T041 [P] [US3] Footer View in `src/apps/web/src/views/site-footer-view.tsx`: copyright (data-model.md: site_settings.copyright_line), repeated nav with "Buy the Book" hidden when no retailer links are configured — FR-002a covers the footer as well as the header, contact `mailto:` link + visible address text (data-model.md: site_settings.contact_email; FR-009), platform-iconed social links (data-model.md: site_settings.social_links; FR-017c), newsletter link only when configured (data-model.md: site_settings.newsletter_url; FR-009a); unconfigured items omitted (FR-011e)
- [ ] T042 [US3] Shell composition + buy-anchor behavior: wire header/footer into T025's `src/apps/web/src/routes/_site.tsx` pathless layout (never `root.tsx`, which stays shell + providers per `react-routing.md` §4 — the chrome must not wrap `/admin/**`, the holding page, or the 503 page); `/#buy` scrolls the hero fully visible under the header and moves focus to the buttons, same-site bio links behave identically (FR-008); reduced-motion honored (FR-010c)
- [ ] T043 [P] [US3] Unit tests + visual stories for header and footer (all three viewports, including collapsed-menu interaction stories)
- [ ] T044 [P] [US3] Playwright E2E in `src/apps/web-e2e/tests/navigation.spec.ts`: US3 scenarios 1–5 (menu focus trap, Escape, focus return, buy-anchor focus), axe scan of `/` and `/about` with zero WCAG 2.2 AA violations (SC-008), SC-004 layout checks at the three widths

---

## Phase 6: User Story 4 — Edit Site Content as an Admin (P4)

**Goal**: Sign-in, admin panel, every content category editable, photo
pipeline, launch control.

**Independent Test**: Sign in as seeded admin, change each content
category, confirm the public pages reflect it (quickstart §3–§4, §6–§7).

Every admin route below nests under T046's `admin.tsx` layout middleware
**and** obtains the admin with `getAdmin(context)` in its own loader and
action (research R17) — the three `admin_.*` routes in T045 are the only
exceptions, and each declares its own middleware.

- [ ] T045 [US4] Sign-in, change-password, and sign-out **outside** the authenticated layout (flat-routes trailing underscore, research R17 — nested under `admin.tsx`, the guard would redirect them to themselves forever): sign-in route + action in `src/apps/web/src/routes/admin_.sign-in.tsx` + `src/apps/web/src/pages/admin-sign-in/` (middleware: store-health + origin check): throttle order source-block → email-delay → Argon2 verify with dummy verify for unknown emails, generic + existence-blind messages (FR-020), temp-password 72 h validity (data-model.md: admin_account.temp_password_set_at) with the **expired-temporary-password message shown only after the password verifies**, identical timing, counted as neither failure nor success (contracts/http.md sign-in), session cookie on success (FR-021, FR-014); sign-out action in `src/apps/web/src/routes/admin_.sign-out.ts` (store-health + origin check); and the change-password route in `src/apps/web/src/routes/admin_.change-password.tsx` + `src/apps/web/src/pages/admin-change-password/` (store-health + `requireSessionAllowingPasswordChange` + origin check) — with sign-out, the only route a `must_change_password` session reaches; the current password is **always** required (for a forced change, the temporary password itself, whose 72 h window applies here too — expired shows the same message and means another admin or the recover CLI); sets `password_self_set`, clears `temp_password_set_at`, deletes all the account's sessions and rotates the submitter's (FR-018c/d; contracts/http.md) — in US4 because the seeded admin cannot pass T046's guard without it
- [ ] T046 [US4] Authenticated admin layout `src/apps/web/src/routes/admin.tsx` exporting `middleware`: store-health → `requireAdmin` (redirect to `/admin/sign-in`, or to `/admin/change-password` while `must_change_password` — both outside this layout, so no loop; 401/403 for `.data` and action requests) → origin check on non-GET → `private, no-store` on every response beneath it (data-model.md: admin_account.must_change_password; FR-018d, FR-014); admin chrome + `<Outlet/>`; dashboard route `src/apps/web/src/routes/admin._index.tsx` with launch state + content checklist in `src/apps/web/src/pages/admin-dashboard/`
- [ ] T047 [P] [US4] Book editing in `src/apps/web/src/routes/admin.book.tsx` + `src/apps/web/src/pages/admin-book/`: details + retailer links edited and published by one save (data-model.md: book.title, book.subtitle, book.blurb, book.cover_photo_id, book.retailer_links; FR-012a), per-field update via `orig_<field>` hashes and T012a's server-side diff (FR-013b), T007 link validation with field-level errors (FR-017, FR-017a), launch-gate clear-protection messages (FR-011d), cover picker offering only `ready` photos with alt text and width ≥ 320
- [ ] T048 [P] [US4] Author editing in `src/apps/web/src/routes/admin.author.tsx` + `src/apps/web/src/pages/admin-author/`: name, TipTap editors for both bios producing validated rich-text JSON (data-model.md: author_profile.short_bio, author_profile.full_bio; research R10), headshot picker (width ≥ 320), About-photos list as one field (data-model.md: author_profile.about_photos; FR-013b), per-field update via `orig_<field>` hashes and T012a
- [ ] T049 [P] [US4] Site settings editing in `src/apps/web/src/routes/admin.site.tsx` + `src/apps/web/src/pages/admin-site/`: logo (any `ready` raster photo with alt text, narrow ones included), copyright, contact email (FR-017b), social links from the fixed platform set (data-model.md: site_settings.social_links; FR-017c), newsletter URL, page titles/share descriptions/share images (width ≥ 320), site icon picker allowing any `ready` photo while ICO-typed photos (derived from data-model.md: photo.original_content_type) are selectable only here (data-model.md: site_settings.site_icon_photo_id; FR-016c); per-field update via `orig_<field>` hashes and T012a
- [ ] T050 [US4] Launch control action in `src/apps/web/src/routes/admin.launch.ts`: gate via T011, off-after-first-launch requires the typed `take the site offline` phrase from the warning dialog, compared server-side via T011 — missing/wrong is refused with a message (data-model.md: site_settings.launched, site_settings.launched_once; FR-011c, FR-011d; research R14)
- [ ] T051 [US4] Photo library + upload in `src/apps/web/src/routes/admin.photos.tsx`, `admin.photos.upload.ts`, `admin.photos.$id.ts` + `src/apps/web/src/pages/admin-photos/`: the upload action reads the body only after T046's middleware has authenticated and origin-checked the request, and parses it with `@remix-run/form-data-parser` (`maxFileSize` 20 MB, `maxFiles` 1, 16 KB non-file fields; contracts/http.md Request limits); row-before-bytes upload with processing indicator (FR-016c), pipeline via `@tms/images`' worker pool with the "busy" refusal mapped to 503 + `Retry-After`, header-size refusals shown with the limit, alt-text editing with in-use clear-protection (data-model.md: photo.alt_text; FR-016d), single-transaction removal refused-with-usage-list / `remove_failed` + retry (data-model.md: photo.status; FR-016, FR-016a), photo width shown so admins know which uses a narrow image can fill, admin-only image route `admin.photos.$id.$file.ts` (never `original`) that calls `getAdmin(context)` itself, with `private, no-store` (FR-014a)
- [ ] T052 [US4] Admin preview rendering on public pages for signed-in admins pre-launch: "not set" placeholder markers (never shown to visitors), and image URLs swapped to the admin-only image route for any photo not publicly visible now, so admin preview never renders 404 images (FR-011c, FR-011e, FR-014a; contracts/http.md admin image route) in the home/about pages
- [ ] T053 [P] [US4] Unit tests for US4's app-side modules (the library tests are Phase 2's T013a/T013b): sign-in and change-password page logic (message selection including the expired-temporary-password case), `orig_<field>` form wiring, upload error mapping (size, header dimensions, colour refusal, busy), and photo-picker eligibility (alt text, width ≥ 320, ICO only for the site icon) in the owning `__tests/` directories
- [ ] T054 [P] [US4] Integration tests against test Postgres in the owning routes' `__tests/`: sign-in action (throttle persistence across "restart" = new connection, FR-021; existence-blind messages FR-020; the expired-temporary-password message only after a correct password, with throttle counts unchanged); each admin action's validation/save/concurrency — per-field saves FR-013b including **a full form posted without any client-side diff** that changes one field and leaves another admin's newer save of a different field intact, photo in-use race FR-019a, durability error surfacing FR-013a; the launch action refusing a missing/wrong take-offline phrase; an unauthenticated and a cross-origin upload refused before the body is parsed; every admin loader and action refusing a request whose context lacks the admin (`getAdmin`); image-route visibility flips (FR-014a)
- [ ] T055 [P] [US4] Unit tests + visual stories for admin Views (forms, photo library, dialogs) in their `__tests/`/`__stories/` directories
- [ ] T056 [US4] Playwright E2E in `src/apps/web-e2e/tests/admin-content.spec.ts`, as a separate Playwright **project** ordered after the US1–US3 projects (Playwright `dependencies`), **local target only** (T028): begins by resetting the DB to the freshly-seeded, unlaunched state via T028's local-DB helper (clearing `launched`/`launched_once` so pre-first-launch behavior is reachable despite T028's global setup having launched the stack); anonymous `GET /admin/sign-in` returns 200 and a `must_change_password` session's `GET /admin/change-password` returns 200 (no redirect loop); unauthenticated `/admin/accounts.data?_routes=routes/admin.accounts` and an unauthenticated POST to an admin action are refused with no data (SC-005); then runs quickstart §3–§4 and §6–§7 flows — forced password change, holding page for visitors, launch toggle disabled until the gate passes, content entry incl. real HEIC upload, then **before launch** the visitor's `/` HTML (hydration payload included) contains no book title and `/about.data?_routes=routes/_site.about` returns no biography, launch, SC-003 visibility, un-launch with the typed phrase → 503 with the same no-leak checks, throttling delays, SC-005 unauthenticated refusals, no CSP violations on admin pages — leaving the stack launched again for any later project

---

## Phase 7: User Story 5 — Manage Admin Accounts (P5)

**Goal**: Add/remove admins, set passwords, forced change, recovery.

**Independent Test**: quickstart §5 — handover without developer
involvement (SC-006).

- [ ] T057 [US5] Accounts page + actions in `src/apps/web/src/routes/admin.accounts.tsx` + `src/apps/web/src/pages/admin-accounts/` (under T046's middleware; loader and every action call `getAdmin(context)`): add admin (policy via T009, sets temp markers per data-model.md: admin_account.must_change_password, admin_account.temp_password_set_at), remove with last-admin refusal naming the rule (data-model.md: admin_account.password_self_set; FR-019), set-another's-password with same markers + immediate session end (FR-018b, FR-018c)
- [ ] T058 [P] [US5] Recovery CLI in `src/apps/web/src/cli/recover.ts` per contracts/ops-cli.md (bundled by T021's build step): existing-account-only, transactional preconditions, policy check, session termination, exit codes (FR-018b)
- [ ] T059 [P] [US5] Operator runbook `docs/runbooks/no-admin-accounts.md` per contracts/ops-cli.md §Runbook: store-identity verification, backup restore, manual SQL + Argon2id hash one-liner + FR-018d markers, restart step, backup retention note (FR-018e)
- [ ] T060 [P] [US5] Integration tests (the repository-level last-admin and expiry races are Phase 2's T019a, the seed CLI's T028a): the accounts route's actions end to end, change-password-only gating across every admin action and `.data` loader, and recover CLI preconditions (policy refusal, never-creates, session termination, exit codes) in `src/apps/web/src/cli/__tests/recover.test.ts` and `src/apps/web/src/routes/__tests/admin.accounts.test.ts`
- [ ] T061 [US5] Playwright E2E in `src/apps/web-e2e/tests/admin-accounts.spec.ts`, as a Playwright project ordered after T056 (`dependencies`), **local target only** (T028): begins with its own DB reset to the freshly-seeded state via the same local-DB helper, **including truncating `email_throttle`/`source_throttle`** (those rows persist by design, FR-021, and T056's throttling scenario would otherwise delay the first sign-in here), then runs the SC-006 handover flow, removal refusals, and forced-change loop (it is the final project, so its end state binds nothing)

---

## Phase 8: Polish & Cross-Cutting

- [ ] T062 [P] Package READMEs: per-package env loader choice (Rule VIII), `main-postgres` non-HTTP test pattern (Rule VI mocking discipline), `web-e2e` local-only stateful projects and how the local-DB helper reaches Postgres, and `web` deployment notes — TLS termination + `PUBLIC_ORIGIN`; `TRUST_PROXY` as the number of proxies in front of the app, and that the web port must be reachable **only** through the proxy when it is ≥ 1 (compose binds `127.0.0.1`; firewall otherwise); the proxy's request-body limit raised to ≥ 21 MB (nginx `client_max_body_size 21m` — the 1 MB default turns every phone upload into a bare 413); ≥ 1 GB container memory for HEIC processing; and that putting a CDN in front means revisiting the `private` image caching and adding a purge story (research R7, R8, R9, R17); repo-root README with stack boot + profile documentation (Rule VII)
- [ ] T063 [P] Update `AGENTS.md` + `CLAUDE.md` identically with the project overview additions (packages, compose boot, amendments pointer)
- [ ] T064 Coverage + gate audit: every package meets the 90/90/90/90 floors, `pnpm -r run env:check` green, `biome` clean, CI runs the full Rule V matrix including compose E2E and the CLI-bundle smoke step, and the shipped headers (CSP directives and nonce, `Cache-Control` per response kind), CSRF/origin behavior, and request limits match contracts/http.md
- [ ] T065 Run quickstart.md end-to-end against the compose stack and fix anything it surfaces (SC-001–SC-009 spot checks)

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2 → stories**: T001 blocks everything; T005/T006 block
  UI tasks (T020, stories/visual tests); T014–T015 block T016–T019; T012a
  blocks T016; T013 blocks T019/T051; T021–T026 (T023a included) block all
  route work; T027 blocks manual story validation and US4/US5 E2E. Each
  Phase 2 test task follows the code it covers: T013a after T007–T012a,
  T013b after T013, T019a after T016–T019, T028a after T021–T027.
- **US1 (T029–T034a)**: only Phase 2. T029 is shared infrastructure placed
  in the earliest story that needs it (the speckit convention for entities
  serving multiple stories); it blocks T031 (cover image) and the
  T036/T051 consumers in later stories.
- **US2 (T035–T039)**: Phase 2 + T029. Independent of US1's hero.
- **US3 (T040–T044)**: Phase 2. Buy-anchor E2E (T044) is fully checkable
  once US1's hero exists; the task's own scope (header/footer/menu) is not
  blocked by it.
- **US4 (T045–T056)**: Phase 2. T045–T046 block T047–T052; T051 depends on
  T013/T019/T029 patterns.
- **US5 (T057–T061)**: Phase 2 + T045–T046 (US4's sign-in, change-password,
  and admin layout).
- **Polish (T062–T065)**: after the stories it audits.

### Parallel opportunities

- Phase 1: T003–T006 in parallel after T001–T002.
- Phase 2: T007–T012a all parallel; T013 parallel with them; T016–T019
  parallel after T015; T024/T028 parallel with route shell work; the test
  tasks T013a/T013b/T019a/T028a run in parallel once their code exists.
- Within each story, the test tasks ([P]) run in parallel once their
  implementation tasks exist. US1, US2, and US3 can proceed in parallel
  after Phase 2, with one shared edge: T036 (and later T051) consume US1's
  T029 image route, so US2's page work can start in parallel but its
  photo rendering waits on T029. US4 and US5 share the admin shell and run
  sequentially after it.

## Implementation Strategy

**MVP = Phase 1 + Phase 2 + US1**: a bootable stack whose Home page sells
the book from seeded content. Each later story is an independent increment
in spec priority order (US2 → US3 → US4 → US5), with Polish last.
Delivery follows `pr-conventions.md`: stacked functional PRs (≤ 400 lines
each; Phase 2 alone will span several) with one non-functional PR on top
carrying `__tests/`, `__stories/`, E2E suites, and docs; the Rule V gates
must pass on the stack as a whole before it merges. Phase 2's
non-functional PR carries T013a, T013b, T019a, and T028a, so `@tms/domain`,
`@tms/images`, `@tms/main-postgres`, and the `@tms/web` shell reach their
90% floors in the stack that introduces them rather than several stacks
later.
