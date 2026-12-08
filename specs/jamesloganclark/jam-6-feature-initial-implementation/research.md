# Research: Author Website — Initial Implementation

**Feature**: `specs/jamesloganclark/jam-6-feature-initial-implementation/spec.md`
**Date**: 2026-12-08

Each decision resolves a NEEDS CLARIFICATION from the plan's Technical
Context, a Deviation from the ERD, or a conflict the spec flags between the
ERD and the shared rules. Where the spec and the ERD disagree, the spec
wins; where the ERD and the shared rules disagree, the rules win unless a
constitution amendment says otherwise.

## R1. Hosting model: containers, not Vercel

- **Decision**: The site is deployed as Docker containers (the app plus
  PostgreSQL), per Rule VII (`containerized-deployment.md`). The repo-root
  `docker-compose.yml` boots the whole stack; production is any Docker host
  the owner picks (a VPS, Fly.io, Railway, ECS, …). No Terraform root is
  included in this feature; a `deploy` script can be added later per
  `development-workflow.md`.
- **Rationale**: Rule VII is non-negotiable and the ERD's Vercel
  Functions + Vercel Blob design has no container. The spec (Constraints
  from the shared rules) requires the plan to follow the rules or obtain an
  amendment; containerizing needs none. It also dissolves the ERD's
  instance-local SQLite problems (spec Deviation 3) and the serverless
  cold-start risk in SC-007, and makes FR-016c's "platform time and memory
  limits" our own container resources rather than a 10-second function cap.
- **Alternatives considered**: *Vercel per the ERD* — rejected: requires an
  amendment the owner has not given, reintroduces the ERD's storage
  consistency problems, and its function limits make 20 MB HEIC conversion
  (FR-016b/c) genuinely risky. *Kubernetes* — rejected as overkill; compose
  is the rule's canonical surface.

## R2. Application shape: one SSR app, no separate API service

- **Decision**: A single deployable, `src/apps/web` (`@tms/web`): React
  Router framework mode with `ssr: true` (Constitution Amendment A,
  `.claude/rules/server-rendering.md`), serving the public pages, the admin
  panel, and the image routes. Server-side data access happens in route
  loaders/actions and resource routes, which call domain logic in
  `src/libs/` and the repository package in `src/repositories/`. There is
  no separate `src/services/` package and no GraphQL layer.
- **Rationale**: The public pages need per-request HTML (FR-011b/c,
  SC-007), which the amendment grants. Once the app has a server, a second
  HTTP service would only add a network hop, a second container, CORS, and
  cross-service session handling — while FR-014's "no access through any
  interface" gets harder the more interfaces exist. React Router
  actions/loaders are the framework's intended data surface.
  `repository-structure.md`'s dependency direction (recommended, not
  mandatory) is kept close: app → libs/repositories.
- **Alternatives considered**: *Next.js + Payload per the ERD* — rejected:
  `react-routing.md` forbids other routers/frameworks without an amendment
  far broader than Amendment A, and Payload would bring its own admin UI
  outside the testing rules. *GraphQL Yoga service + SPA app* — rejected:
  two deployables and a public data API contradict FR-014a's "public read
  access limited to what the public site shows"; the SPA half would still
  violate FR-011b/SC-007. *Static prerender within the rules* — rejected:
  every save would need a rebuild+redeploy inside the SC-003 minute, and
  prerendered files still need FR-011c gating.

## R3. Durable storage: PostgreSQL for everything, including photo bytes

- **Decision**: One PostgreSQL 17 instance (container, named volume) owned
  by `src/repositories/main-postgres` holds all durable state: content,
  admin accounts, sessions, throttle counters, photos' metadata **and
  binary data** (originals and derivatives as `bytea`). Backups are
  `pg_dump` on a schedule, documented in the runbook.
- **Rationale**: Spec Deviation 3 requires storage that meets FR-013
  (every server sees a save immediately), FR-013a/SC-009 (durability),
  FR-018c/FR-019a/FR-021 (cross-server consistency, transactional
  invariants) — a single transactional store satisfies all of them without
  distributed coordination. Putting photo bytes in Postgres makes FR-016's
  "removing a photo deletes every stored version" a single transaction, and
  FR-019a's remove-vs-use race an ordinary FK/transaction problem. Scale
  supports it: one book, one author, tens of photos; derivatives are
  hundreds of KB, originals ≤ 20 MB, total well under a few GB. Images are
  served through app resource routes with long-lived cache headers, so the
  DB sees only cache misses.
- **Alternatives considered**: *ERD's instance-local SQLite + Blob backup*
  — rejected by the spec itself (Deviation 3: loses edits across instances,
  backups race). *S3/MinIO for media + Postgres for data* — rejected for
  now: a second stateful service, cross-store delete consistency for
  FR-016, and compose/E2E surface, for capacity this site will never need.
  The repository layer isolates the choice; moving bytes to object storage
  later is a contained change. *SQLite in the app container* — rejected:
  ties data to one replica, violating FR-019a's "across every running
  server".

## R4. Database access: Drizzle ORM + SQL migrations

- **Decision**: `drizzle-orm` with the `postgres-js` driver and
  `drizzle-kit` SQL migrations, all inside `src/repositories/main-postgres`
  (`@tms/main-postgres`). The package exports typed repository functions
  (and the Zod schemas for their inputs), never the raw client. Migrations
  run from a one-shot compose service on deploy.
- **Rationale**: TypeScript-first, strict-mode friendly, plain SQL
  migrations reviewable in PRs, no codegen service. Keeps every
  DB-touching line in the repositories category per
  `repository-structure.md`.
- **Alternatives considered**: *Prisma* — heavier runtime, its own query
  engine binary in the image. *Kysely* — fine, but Drizzle's schema-as-TS
  doubles as the typed data model. *Raw SQL* — loses type safety at the 90%
  coverage bar.

## R5. Sessions: opaque DB-backed tokens in HttpOnly cookies

- **Decision**: On sign-in the server stores a session row (hashed token,
  account id, created/last-seen/expiry) and sets an HttpOnly, SameSite=Lax
  cookie with the opaque token, `Secure` whenever `PUBLIC_ORIGIN` is an
  `https://` origin (production behind the host's TLS-terminating proxy;
  the plain-HTTP local compose stack omits it so WebKit keeps the cookie). Every admin-gated
  loader/action validates the session against the DB and reads the
  account's `must_change_password` flag **at check time** (no session-level
  copy, so another admin resetting the password takes effect on existing
  sessions immediately). Removing
  an admin or setting their password deletes that account's session rows in
  the same transaction (FR-018c), effective on every server immediately.
- **Rationale**: FR-018c's "sessions end immediately, on every server"
  rules out stateless JWTs (they can't be revoked without a server-side
  list — at which point the list *is* the session store). DB-backed
  sessions also give FR-018d's change-password-only gating one enforcement
  point.
- **Alternatives considered**: *jose JWTs* — `tooling-standards.md`
  mandates jose *if* JWTs are used; we use none, so the rule imposes
  nothing. *Redis sessions* — a second store for no gain at this scale.

## R6. Password hashing and policy

- **Decision**: Argon2id via `@node-rs/argon2` (mandated by
  `tooling-standards.md`). Policy per FR-018d: ≥ 12 characters, rejected if
  on a bundled common/breached-password list — a top-100k list (from the
  SecLists "10-million-password-list-top-100000" file) compiled into
  `src/libs/domain` as a checked-in asset and consulted locally.
  Temporary-password bookkeeping (`must_change_password`,
  `temp_password_set_at`, 72 h expiry) lives on the account row.
- **Rationale**: A local list keeps sign-up/seed flows offline and private
  (no k-anonymity API call with user-derived data); 100k entries ≈ 1 MB and
  covers the "commonly used" bar. FR-018d's markers are data-model
  concerns, captured in data-model.md.
- **Alternatives considered**: *HaveIBeenPwned range API* — better corpus
  but adds a runtime network dependency and an availability question at
  sign-in/seed time; can be layered later.

## R7. Sign-in throttling: Postgres counters, spec-fixed parameters

- **Decision**: Implement FR-021 entirely in Postgres so counts survive
  restarts and bind all servers:
  - **Per submitted email** (the "per account" limit, keyed by the
    normalized submitted email **whether or not an account exists**, with a
    dummy Argon2 verify for unknown emails, so timing and messages never
    reveal account existence — FR-020): a row tracking consecutive failures
    and `not_before` — delay doubles 1 s → 2 s → 4 s → 8 s → 10 s (cap).
    Attempts inside the delay are refused without a password check and
    without sleeping. The check is **claim-then-verify** in one atomic
    upsert: the row's `not_before` is advanced *before* Argon2 runs
    (`UPDATE … SET not_before = … WHERE not_before <= now()` claims the
    slot), so 50 parallel attempts fired as the delay expires get one
    password check, not 50 — FR-021's "across all sources and servers" cap
    held under concurrency (FR-019a). A success after the delay clears the
    row (so the delay "lifts within 10 s once the attack stops").
  - **Per source**: fixed-window hourly counters keyed by source bucket:
    IPv4 address, IPv6 /64, /56, and /48. Hourly caps: 100 (IPv4 address
    and /64), 150 (/56), 250 (/48). A short-window tolerance admits manual
    retrying (one attempt / 5 s for 3 min ≈ 36 attempts, under half the
    hourly cap) before the hourly block kicks in. Refused-inside-delay
    attempts count against their source. A source over its cap is refused
    for the rest of its window.
  - **Source address (who the server believes is asking)**:
    `TRUST_PROXY` (required in `env.ts`, no default, so nobody forgets to
    set it) is a **hop count**, the number of reverse proxies in front of
    the app that each append the address they received the request from
    to `X-Forwarded-For`. `0` (local compose, or the app exposed
    directly): the source is the socket's remote address and every
    `X-Forwarded-For` header is ignored. `N ≥ 1`: all `X-Forwarded-For`
    headers are joined into one comma-separated list and the source is the
    entry **N places from the right**. The trusted proxies wrote those
    entries; everything to their left came from the client and is
    ignored, the left-most entry included. A request that carries fewer
    than N entries did not come through the proxy chain, so the socket
    address is used instead. That address is the direct caller, so it
    can't be spoofed either. Before bucketing, the address is normalized:
    port and brackets stripped, IPv4-mapped/compatible IPv6
    (`::ffff:a.b.c.d`, `::ffff:0:a.b.c.d`) collapsed to the IPv4 address
    `a.b.c.d` (a Node server listening on `::` reports every IPv4 client
    in mapped form, and treating that as IPv6 would put **all** IPv4
    clients in one /64 bucket), and IPv6 zero-compressed to its full form
    before the /64, /56 and /48 prefixes are taken. Deployment notes
    (T062) say the web port must not be reachable except through the
    proxy when `TRUST_PROXY ≥ 1` (bind the compose port to `127.0.0.1` or
    firewall it), because a direct caller could otherwise write its own
    `X-Forwarded-For`. Counters are pruned opportunistically; recovering
    from throttling never needs deployment action.
- **Rationale**: Numbers and behavior are lifted directly from FR-021 and
  its edge cases. Postgres gives the required restart-survival and
  cross-server view with `INSERT … ON CONFLICT` upserts; no Redis needed.
- **Alternatives considered**: *In-memory token buckets* — violate "counts
  MUST NOT reset when a server restarts". *Redis* — second store, same
  objection as R5.

## R8. Image pipeline: sharp + WASM libheif for HEIC

- **Decision**: `src/libs/images` (`@tms/images`) wraps the pipeline:
  1. Sniff the real content type (magic bytes); enforce the FR-016c
     allowlist (JPEG/PNG/WebP/AVIF/HEIC/HEIF, ICO for the site icon only)
     and the 20 MB cap (FR-016b).
  2. **Read dimensions from the header before decoding anything** and
     refuse oversize inputs with a message naming the limit. For HEIC/HEIF
     the dimensions come from the primary item's `ispe` property; for
     everything else, from `sharp(input).metadata()`, which reads only the
     header. A 20 MB file can declare enormous dimensions (a HEIF grid, or
     a long-run PNG/WebP), and decoding it would exhaust the one container
     that also serves the public site. The limits are
     `MAX_HEIF_PIXELS = 100 MP`, because the WASM decode materializes full
     RGBA (≈ 400 MB at the cap), and `MAX_RASTER_PIXELS = 210 MP` for
     sharp-decoded formats, where libvips streams and JPEG shrink-on-load
     keeps memory bounded. Both sit above current phone and camera output
     (48 MP iPhone HEIC, ~63 MP iPhone panoramas, 200 MP phone JPEGs), so
     FR-016b's "straight from a phone or camera" holds. sharp also gets
     `limitInputPixels: MAX_RASTER_PIXELS` as a backstop.
  3. HEIC/HEIF: decode the pixels with **`libheif-js`** (libheif compiled
     to WASM). `heic-decode` was rejected because it returns bare RGBA and
     drops the colour profile. libheif applies the HEIF transformations
     (`irot`/`imir`) on decode, so HEIC pixels arrive upright and **EXIF
     orientation is not applied again** for HEIC. (Per the HEIF spec, the
     transformation properties are authoritative, and applying both
     double-rotates portrait photos.) libheif-js doesn't expose the colour
     profile, so `@tms/images` reads the primary item's `colr` property
     itself with a small ISOBMFF box walker (`meta` → `iprp` → `ipco`/`ipma`,
     the same walk that finds `ispe`):
     - `nclx`: primaries and transfer codes. sRGB/BT.709 (1) with the sRGB
       or BT.709 transfer is passed through. Display P3 (12, SMPTE EG 432-1)
       with the sRGB transfer (13) is converted.
     - `prof`/`rICC`: the ICC bytes, identified as sRGB or Display P3 by
       their colorant tags (`rXYZ`/`gXYZ`/`bXYZ`) and TRC, within a
       tolerance.
     - No `colr`: sRGB, the HEIF default.
     **Display P3 → sRGB** (iPhone HEICs are P3) is an exact conversion on
     the decoded RGBA in `@tms/images`: linearize with the sRGB transfer
     (which P3 shares), apply the D65 P3→sRGB 3×3 matrix, clip to gamut,
     and re-encode. This runs before the pixels reach sharp, because
     sharp assumes raw input is sRGB. Any other colour space (BT.2020, PQ,
     HLG, an unrecognized ICC) is **refused** with a clear message ("this
     photo uses a colour format the site can't convert; export it as JPEG
     and upload that"), never silently mis-coloured (FR-016e). The refusal
     is logged with the colour parameters so support can be added if real
     uploads hit it.
     ICO (site-icon only) **bypasses the raster pipeline**, since libvips
     cannot decode ICO, and is handled by its own branch. The directory is
     parsed, capped at **16 frames, each at most 256×256** (the format's
     own maximum), and **every frame is decoded and re-encoded as a fresh
     PNG frame** in a new ICO:
     - PNG frames are decoded and re-encoded by sharp, which drops every
       ancillary chunk (`eXIf`, `tEXt`/`iTXt`/`zTXt`, `tIME`, …).
       Copying a PNG frame's bytes would keep its EXIF and GPS data.
     - BMP/DIB frames are decoded from their pixel data by our own decoder
       (1/4/8/24/32 bpp plus the AND mask) and then encoded by sharp.
     Trailing or non-frame data never survives. The result is stored as the
     `icon` variant alongside the private original, with no other
     derivatives, so the served variant is never a byte copy of any part
     of the upload. All other formats go to `sharp` directly.
  4. `sharp`: apply EXIF orientation (`.rotate()`, non-HEIC only), convert
     to sRGB (sharp converts from any embedded ICC profile, which covers P3
     JPEGs from phones), strip all metadata (orientation already applied),
     and emit derivatives.
  5. **Dimensions and derivatives.** The minimum is on **width only**,
     measured **after** orientation is applied (a 4000×300 sensor image
     rotated 90° is 300 wide), because the derivative ladder is
     width-based. A photo narrower than 320 px is **accepted**, since
     logos, wordmarks and PNG favicons are often 120–256 px. Its
     oriented width and height are recorded on the photo, and it is
     selectable **only as the logo or site icon**. The cover, headshot,
     About photos and share images need a width of at least 320 px; the
     picker hides narrower photos for those uses and the save re-checks
     (data-model.md: photo.width).
     Derivatives:
     - Widths 320/640/960/1440/2048 as WebP (quality ~80). Each is emitted
       only when it is at most the source width, except `w320`, which is
       emitted at min(source width, 320) so every photo has at least one
       rung.
     - A JPEG fallback at min(source width, 1440).
     - A 1200×630 JPEG share image for photos at least 320 px wide. It is
       **letterboxed** (`fit: 'contain'`) on the theme's background colour,
       passed in by the caller because `libs` imports no styles. A
       `cover` crop would keep only a thin strip of a portrait (≈2:3) book
       cover or headshot, and those are exactly FR-011b's share
       fallbacks. It MAY scale up from a 320 px source, which is
       acceptable for a link preview.
     - An `icon` variant. An ICO upload gets it at upload time (the
       re-encoded container; ICO photos have no other use). A raster photo
       gets it **lazily, when it is selected as the site icon**, as a
       center-cropped 64×64 PNG. Generating it for every upload would pay
       an encode and store a permanent row for a variant at most one
       photo uses. Either way, whichever allowed image the admin picks as
       the site icon has something to serve at `/favicon.ico`.
     The original upload is stored privately (FR-011a) and is deleted with
     the photo (FR-016).
  6. **Off the event loop.** The whole decode/convert/encode run executes
     in a `worker_threads` pool (`src/libs/images/src/pool.ts`, concurrency
     1 by default and at most 2). WASM libheif runs synchronously on its
     thread, so a decode on the main thread would stall every public SSR
     request, image response and `/healthz` probe for seconds (SC-007, and
     a failed healthcheck could restart the container mid-upload). The
     queue is bounded: at most 4 uploads wait, and beyond that the upload
     is refused with "the server is busy processing photos, try again in
     a minute" (HTTP 503 + `Retry-After`, nothing stored). Workers get
     `resourceLimits` for their JS heap. WASM/ArrayBuffer memory isn't
     covered by `resourceLimits`, which is why the step-2 pixel caps are
     the real memory bound. Deployment notes (T062) give the container at
     least 1 GB of memory for one concurrent 100 MP HEIC.
  Upload-in-progress state is recorded first (the `processing` row is
  committed before the pipeline runs). All the photo's bytes (original and
  derivatives) are then written **in one transaction together with the
  `processing → ready` flip**, which is conditional on the row still being
  `processing` (data-model.md photo transitions). A crash therefore leaves
  a listed `processing` row with no bytes, never an unlisted orphaned
  original, and the staleness sweep marks it `failed_upload` so the admin
  can remove it (FR-016).
- **Rationale**: `sharp`'s prebuilt libvips does **not** decode HEIC
  (HEVC patent licensing), so plain sharp silently fails iPhone uploads,
  which is the exact risk the spec's "budget for it" note flags. WASM
  libheif needs no custom native build, which keeps the Dockerfile simple
  and multi-arch. In our own container the decode cost (a few seconds and
  a few hundred MB peak for a 48 MP photo) is acceptable and documented,
  because it runs in the worker pool and the main thread stays free;
  FR-016c's "processing" indicator covers the wait. FR-016e's "keep colour
  appearance" is the reason the colour profile is read and converted
  explicitly rather than trusted to a decoder that drops it.
- **Alternatives considered**: *Custom libvips build with libheif* —
  fastest at runtime but a fragile, slow Docker build and a patent-exposure
  question to answer alone. *Dropping HEIC* — the spec's working default
  says accept-and-convert; dropping it is an owner decision not taken.
  *Client-side conversion* — can't be trusted (FR-014: validation is
  server-side) though it may be added as a UX nicety later. *`heic-decode`*
  (the thin wrapper this plan first named) — drops the colour profile, so
  iPhone P3 photos would come out dull or shifted (FR-016e). *A full CMS
  in WASM (lcms2) for arbitrary ICC profiles* — more code and memory for
  profiles no phone emits; the refusal message plus logging covers the
  rare case, and the converter can be swapped in later behind the same
  function. *Decoding on the main thread* — stalls the whole site for
  seconds per HEIC (SC-007, `/healthz`).

## R9. Image serving and caching

- **Decision**: Resource routes serve derivatives at content-addressed URLs
  (`/images/<photoId>/<variant>-<contentHash>.<ext>`). Public requests are
  checked per request: the photo must be publicly visible *now* (site
  launched, photo linked from public content). Allowed responses carry
  `Cache-Control: private, max-age=31536000, immutable`, **`private`, not
  `public`**. `public` would let any shared cache (a corporate or ISP
  proxy, or a CDN the owner later switches on with one DNS change) keep
  the file for a year, and nothing in the product could purge it.
  `private` keeps the browser-cache benefit and makes "the only external
  copies are visitors' browsers" true by construction. Refusals carry
  `no-store` and 404 (FR-014a: refusals are never cached beyond the
  window). Admin preview of not-publicly-visible photos uses a separate
  admin-only route gated by session, with `Cache-Control: private,
  no-store` (FR-011c/FR-014a). No CDN is configured initially, so "purge
  CDN copies" (an owner decision the spec leaves open) is moot: the only
  external caches are visitors' browsers, which the spec accepts. Putting
  a CDN in front later means revisiting this header together with a
  purge story; it is not a DNS-only change.
  Bytes are read through one repository function,
  `readVariantBytes(photoId, variant, contentHash)`, from the separate
  `photo_blob` table (data-model.md), so no metadata query can pull bytes
  by accident. No route ever serves `original`, so the 20 MB reads happen
  only inside the upload pipeline.
- **Rationale**: Per-request checks make switch-off and unlinking take
  effect at our servers within SC-003 by construction; content-hash URLs
  make long browser caching safe for visible content and bound the cost of
  DB-stored bytes.

## R10. Rich text (full biography): TipTap, stored as ProseMirror JSON

- **Decision**: Both bios are rich text (FR-017a allows links "inside the
  bios", plural), edited in the admin panel with TipTap (headless
  ProseMirror): the full biography allows paragraphs, headings,
  bold/italic, lists, and links; the short bio allows a single paragraph
  with bold/italic and links. Stored as ProseMirror JSON;
  rendered to HTML on the server by our own renderer that emits only that
  node allowlist. Link marks are validated at save per FR-017a
  (`https://` absolute, `mailto:` with one address and no parameters, or a
  same-site path — `/`, `/about`, `/#buy`). "Empty or only whitespace"
  (FR-011d) is computed from the JSON's text content.
- **Rationale**: A structured document validated server-side is the only
  way to enforce FR-017a inside bio text without HTML sanitization
  guesswork; our own renderer keeps untrusted HTML out entirely.
- **Alternatives considered**: *Markdown textarea* — simpler but link
  validation and the whitespace-empty rule get regex-shaped, and the admin
  UX for a non-technical owner is worse. *Lexical* — equivalent; TipTap
  chosen for maturity of its React bindings. *Storing sanitized HTML* —
  rejected: sanitizers are a bigger attack surface than an allowlist
  renderer.

## R11. UI foundation: Tailwind v4 tokens + shadcn/ui primitives

- **Decision**: `src/styles/tailwind` (`@tms/styles-tailwind`) owns the
  Tailwind v4 setup and the black-and-gold **single dark theme** tokens
  (Amendment B): shadcn-convention CSS variables (`--background`,
  `--primary`, …) defined once on `:root` in oklch, mapped via
  `@theme inline`. `src/components/react` (`@tms/components-react`) hosts
  the shadcn/ui primitives the site needs — Button, Input, Label, Sheet
  (mobile nav), Dialog/AlertDialog (confirmations), Form bits — vendored
  via the shadcn CLI, then owned, tested, and storied like any other code.
  Composed site components follow MVC-FC in the app package.
- **Rationale**: The ERD requires Tailwind + shadcn and token-only styling;
  the shared rules place shared styling in `src/styles/` and reusable
  primitives in `src/components/`. Vendored shadcn code is ours, so Rule
  VI's five visual modes and coverage apply to it — the set is kept to the
  primitives actually used to bound that cost.
- **Alternatives considered**: *Radix directly* — shadcn is Radix with
  sensible styling; starting lower buys nothing. *No component package* —
  violates `repository-structure.md`'s boundary heuristic for reusable
  primitives.

## R12. Storybook/test infrastructure packages

- **Decision**: `src/libs/storybook` (`@tms/storybook`) owns the viewport
  catalogue (`./viewports`: mobile 390×844, tablet 768×1024, desktop
  1440×900 as the category representatives) and the shared
  `expectVisualMatch`/`expectSnapshotMatch` helpers (`./visual`), as
  `testing-discipline.md` and `tooling-standards.md` require. Storybook 9
  with the Vitest addon runs stories headlessly inside each UI package's
  `test:unit`. Playwright E2E lives in `src/apps/web-e2e` honoring
  `E2E_TARGET` (local compose build vs remote URL). MSW mocks nothing yet
  in integration tests except where the app has true HTTP boundaries
  (none initially — data access is in-process), so integration tests
  exercise loaders/actions against a test Postgres via the repository
  package, documented per-package as the rules require for non-HTTP
  boundaries.
- **Rationale**: These are rule-mandated structures; the only choice made
  here is the concrete viewport set, chosen to straddle Tailwind's default
  breakpoints and match SC-004's named widths.

## R13. Seeding and recovery: one-shot CLI in the app image

- **Decision**: The web app package ships `cli/seed.ts` and
  `cli/recover.ts`, built into the image and run deliberately as one-shot
  containers (`docker compose run --rm web node dist/cli/seed.js`, or the
  host platform's equivalent). Credentials come from environment variables
  read at invocation (`SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD`,
  `RECOVER_ADMIN_EMAIL`/`RECOVER_TEMP_PASSWORD`), which are *not* part of
  the server's `env.ts` schema — the server never reads them, so leftover
  values are inert (FR-018a). Both commands enforce FR-018a/b's
  preconditions transactionally (seed: store readable *and* empty; recover:
  store readable *and* account exists) and FR-018d's policy, and exit
  non-zero with a reason otherwise. The server itself never seeds; a
  readable store with zero admins is a failed load (FR-018f) and the app
  serves only a 503 error page while logging store identity and reason.
  **Build**: `react-router build` emits only `dist/client/**` and
  `dist/server/index.js`, so the package's `build` script runs a second
  step afterwards. **esbuild** bundles `src/cli/seed.ts`,
  `src/cli/recover.ts` and the server entry `src/server/main.ts` (R17) to
  `dist/cli/seed.js`, `dist/cli/recover.js` and `dist/main.js`
  (`--platform=node --format=esm`). The `@tms/*` workspace packages are
  inlined, so the pruned runtime image needs no TypeScript sources. Native
  and WASM dependencies (`sharp`, `@node-rs/argon2`, `libheif-js`) and
  `postgres` stay external and come from the pruned production
  `node_modules`. CI smoke-runs `node dist/cli/seed.js` in the built image
  with no seed variables and asserts exit code 2, so a broken bundle fails
  the PR.
  Seeded accounts get `must_change_password = true` but
  **no** `temp_password_set_at`, so the seeded password does not expire.
  FR-018d lists the passwords that expire after 72 h ("set by another
  admin, by the recovery action, or added directly in storage") and
  leaves seeding out each time it lists them, while including seeding in
  the "must be replaced" sentence next to it. An expiring seed password
  would force a developer to run `recover` whenever the owner first signs
  in more than three days after setup, which is the involvement SC-006
  avoids. The forced change at first sign-in still applies.
- **Rationale**: Matches the spec's "separate, deliberate, one-shot
  deployment-level action" exactly; a CLI in the same image reuses the
  repository layer and password policy without a second artifact.
- **Alternatives considered**: *Seed-on-start when DB empty* — explicitly
  forbidden (FR-018a). *A separate ops image* — more surface, no benefit.

## R14. Launch gate, holding page, and publishing semantics

- **Decision**: `site_settings.launched` drives FR-011c through the
  `_site.tsx` layout's **route middleware** (R17), never through a layout
  loader alone. When the site isn't launched and there is no completed
  admin session, it renders the holding page: "coming soon" + `noindex`
  before first launch, and 503 "temporarily unavailable" with
  `Retry-After` once `launched_once` is set.
  Admin-rendered responses always carry `Cache-Control: private,
  no-store`. Anonymous public HTML (holding page included) carries
  `Cache-Control: no-cache`, which revalidates on every load (so every
  load reflects the DB, FR-013/SC-003 by construction) but, unlike
  `no-store`, keeps the page eligible for the browser's back/forward
  cache. A Back press on a phone then restores the page instantly instead
  of re-downloading it. That is no more stale than the visitor's open
  tab was a moment earlier.
  The launch gate (FR-011d) and clear-protection are enforced in the
  domain layer inside the same transaction as the save. Switching off
  after first launch requires a **typed confirmation**: the warning dialog
  asks the admin to type `take the site offline`, and the action compares
  the submitted phrase server-side (trimmed, case-insensitive). A missing
  or wrong phrase is refused with a message, so a boolean flag replayed
  by a script can't take the site down (FR-011c).
- **Rationale**: Per-request rendering (Amendment A) makes all of FR-011c
  a plain conditional; no cache invalidation machinery is needed to meet
  SC-003. SC-007 is met by SSR + content-hashed immutable images + minimal
  JS on public routes, plus hero markup built for LCP: the cover `<img>`
  is eager with `fetchpriority="high"`, has `srcset`/`sizes` over the
  w320–w2048 WebP set and explicit `width`/`height` (no layout shift), and
  is preloaded with `<link rel="preload" as="image" imagesrcset
  imagesizes>` from the Home route's `links` export. SC-007 is measured by
  a throttled Playwright performance project (R16).

## R15. Concurrency invariants (FR-019a)

- **Decision**: Enforce in the database, not in application memory:
  - Last-admin rule (FR-019): removals and password-sets run in a
    transaction that locks the admin rows (`SELECT … FOR UPDATE`) and
    recounts "admins with self-set passwords" before committing.
  - Photo in-use rule (FR-016a/FR-019a): the scalar photo columns
    (`cover_photo_id`, `headshot_photo_id`, `logo_photo_id`, the share and
    site-icon ids) are FKs (`ON DELETE RESTRICT`).
    `author_profile.about_photos` is a jsonb list with **no FK**, so its
    safety rests on the locking protocol, which every photo-referencing
    save and every removal follows:
    - A save locks each referenced photo row `FOR SHARE` and re-checks
      inside the transaction that every row came back and is `ready`
      (and, for page uses, has alt text and width ≥ 320). `FOR SHARE`
      returns zero rows for a photo whose removal has committed, and the
      save is refused naming the missing photo.
    - A removal locks the photo `FOR UPDATE`. That waits for any in-flight
      referencing save to commit, so the in-use check that follows (a
      fresh READ COMMITTED statement) sees that save's reference.
    Removal is a **single transaction**: lock, in-use check, then
    `DELETE FROM photo` (cascading to `photo_version` and `photo_blob`).
    There is no persisted `removing` state, because an uncommitted status
    is visible to no one and a committed one could strand a photo if the
    process died before the delete. If the transaction fails it rolls
    back whole, so every version still exists and nothing is half-removed.
    A **separate** follow-up transaction then marks the photo
    `remove_failed` with the error. That makes it unselectable, and its
    only action is retrying the same single-transaction removal. If even
    that marking fails, the photo keeps its prior status with all bytes
    intact and the admin sees the error, so it never ends up stuck.
    `processing → ready` is conditional
    (`UPDATE … SET status = 'ready' WHERE id = $1 AND status = 'processing'`)
    and shares a transaction with the byte inserts. If the staleness sweep
    has already marked a slow upload `failed_upload`, the flip updates zero
    rows, the transaction rolls back, and no bytes are stored. The sweep's
    verdict stands.
  - Per-field last-save-wins (FR-013b): the diff is computed **on the
    server**, so it holds without JavaScript and with stale tabs. Every
    admin form carries, per field, a hidden `orig_<field>` with the
    SHA-256 of the canonical JSON of the value it loaded. The action
    writes a field only when the hash of the submitted value differs from
    the submitted `orig_<field>` (`changedFields()` in `@tms/domain`), so
    a full-form post before hydration rewrites nothing the admin didn't
    edit and can't overwrite another admin's newer save. Actions `UPDATE`
    only those columns. Lists are single JSONB columns, so a list is one
    field by construction.
  - Sign-in throttle (FR-021): the per-email delay slot is claimed
    atomically before the password is verified (R7), so concurrent
    attempts cannot multiply password checks.
- **Rationale**: Postgres transactions are the only shared point all
  servers see; FR-019a names exactly these races.

## R16. CI

- **Decision**: GitHub Actions workflow runs the Rule V gate on every PR:
  pnpm install, `format:check`, `lint`, `typecheck`, `test:unit`,
  `test:integration`, `env:check`, then builds the compose stack and runs
  `test:e2e` against it (`E2E_TARGET=local`). After the image build it
  smoke-runs the bundled seed CLI with no seed variables and asserts exit
  code 2 (R13). Husky pre-commit runs the fast subset per Rule V.
  **SC-007 is not a PR gate.** A wall-clock p75 on a shared CI runner is
  too noisy to block merges on. It is measured by a separate Playwright
  project (`perf`, Chromium only) that a second workflow runs nightly and
  on demand (`workflow_dispatch`) against the local compose build. That
  project:
  - emulates the Lighthouse mobile profile through CDP:
    `Network.emulateNetworkConditions` at 150 ms RTT, 1.6 Mbps down and
    750 kbps up, plus `Emulation.setCPUThrottlingRate(4)`. This is the
    conservative stand-in for "a mid-range phone over 4G";
  - loads `/` cold (fresh context, empty cache) 10 times, reading the
    hero's LCP from a `PerformanceObserver`
    (`largest-contentful-paint`);
  - asserts the p75 is ≤ 2.5 s, retrying the whole sample once before
    failing.
  The PR-gating E2E run excludes it (`--project` list), so Rule V's
  every-PR E2E stays deterministic.
- **Rationale**: Mandated by `verification-before-merge.md`; the stack
  build doubles as the Rule VII "bootable with one command" check.
- **Alternatives considered**: *A timing assertion inside the PR E2E run*
  — flaky on shared runners and not comparable to a phone on 4G without
  fixed throttling.

## R17. Server entry, request limits, and route guards

- **Decision — server entry**: `@tms/web` runs its own small Node entry,
  `src/server/main.ts` (bundled to `dist/main.js`, R13), instead of
  `@react-router/serve`. It is Express with `@react-router/express`'s
  `createRequestHandler` over the framework's server build, as
  `.claude/rules/server-rendering.md` allows ("the framework's server
  build"). It exists for three things `@react-router/serve` can't do:
  - **`getLoadContext`**: hands each request a `RouterContextProvider`
    carrying the socket's remote address (for R7's source derivation)
    and a per-request CSP nonce.
  - **Request-body limits**, enforced before React Router sees the
    request (below).
  - **Static assets** served from `dist/client` with long-lived caching.
- **Decision — request-body limits** (the single container also serves
  the public site, so an unauthenticated multi-GB POST must never be
  buffered):
  1. **Global cap at the server entry**, before routing: `POST
     /admin/photos/upload` may carry at most **21 MB** (FR-016b's 20 MB
     file plus multipart overhead), and every other request at most
     **256 KB**, which is ample for the largest admin form (two
     rich-text bios). A `Content-Length` over the cap gets **413** at
     once and the body is never read. Bodies without a declared length
     (chunked) are wrapped in a byte-counting stream that aborts with 413
     the moment the cap is crossed.
  2. **Authentication and the CSRF origin check run before the body is
     read.** They live in route middleware (below), which runs before any
     action and reads only headers and the cookie. Only then does an
     action call `request.formData()`/the multipart parser. Sign-in is
     unauthenticated by nature and relies on the 256 KB cap plus its
     origin check.
  3. **Uploads stream through a multipart parser** with hard limits:
     `@remix-run/form-data-parser` (`parseFormData` with `maxFileSize:
     20 MB`, `maxFiles: 1`, and a 16 KB cap on non-file fields). Anything
     over the limit is refused with FR-016b's message before the
     pipeline runs.
  Deployment notes (T062) say the TLS-terminating proxy's own body limit
  must allow the 21 MB upload. nginx defaults to `client_max_body_size
  1m`, which would turn every phone-photo upload into a bare 413.
- **Decision — route guards are route middleware**, not layout loaders.
  React Router (≥ 7.9, `future.v8_middleware: true`) runs a route's
  `middleware` for **every** request that matches it: document requests,
  single-fetch `.data` requests (including `?_routes=`-filtered ones that
  run only one loader), action POSTs, and resource routes. Layout loaders
  give none of that. Child loaders run in parallel with the layout's, and
  every matched loader's data is serialized into the page. A
  `.data?_routes=` request runs only the named loader. Actions run no
  loaders at all. A layout-loader gate would therefore leak unlaunched
  content in the hydration payload and through `.data` requests. The
  guards are:
  - `_site.tsx` middleware: store-health (FR-018f; an unhealthy store is
    thrown as a 503 that the layout's `ErrorBoundary` renders as the
    temporary-error page), then the launch/session gate. The gate's
    decision (`full`, `holding`, or `unavailable`) goes into router
    context, and after `next()` the middleware sets the document status
    (200 vs 503), `Retry-After`, `X-Robots-Tag: noindex` (pre-first-launch
    only) and `Cache-Control`. The layout's `shouldRevalidate` always
    returns true, so client-side navigations re-evaluate the gate.
  - **Content loaders can't read content without the gate.** The public
    content readers in `src/server/public-content.ts` take a
    `FullViewGrant`, a branded type that only the gate module constructs
    and only for the `full` decision. A `_site` child loader starts with
    `const grant = getFullViewGrant(context)`. When it is null (gated, or
    the middleware didn't run) the loader returns `{ gated: true }` and
    reads nothing. "Forgot to check" is then a type error, not a leak.
  - `admin.tsx` layout middleware (the authenticated panel):
    store-health → `requireAdmin` (a valid session whose account has
    completed any forced change; otherwise redirect to `/admin/sign-in`
    or `/admin/change-password` for page requests, 401/403 for data
    requests and actions) → CSRF origin check on non-GET → `private,
    no-store` on the response. Each admin child loader and action **also**
    obtains the admin through `getAdmin(context)`, which throws when the
    middleware didn't populate it. That is defense in depth, and it makes
    the guard explicit in every route task.
  - Routes that must **not** sit under the authenticated layout opt out
    with the flat-routes trailing-underscore convention:
    `admin_.sign-in.tsx`, `admin_.change-password.tsx` and
    `admin_.sign-out.ts` (URLs `/admin/sign-in` and so on). Nested under
    `admin.tsx`, the guard would redirect an anonymous `GET
    /admin/sign-in` to itself forever, and a `must_change_password`
    session to `/admin/change-password` forever. Each declares its own
    middleware:
    - sign-in: store-health + origin check;
    - change-password: store-health +
      `requireSessionAllowingPasswordChange` + origin check;
    - sign-out: store-health + origin check.
    The dashboard moves to `admin._index.tsx`.
  - **Resource routes declare their guards themselves**, since they have
    no UI parent to inherit from. `images.$photoId.$file.ts` and
    `[favicon.ico].ts` use store-health middleware plus the per-request
    visibility check in the loader. `admin.photos.$id.$file.ts` sits under
    `admin.tsx`'s middleware **and** calls `getAdmin(context)` in its own
    loader.
- **Rationale**: FR-014a/FR-011c say no public page **or data interface**
  serves more than the holding page shows, and FR-014/SC-005 say admin
  data is unreachable without a session "through any interface". Single
  fetch makes every loader a data interface, so the guard has to sit where
  every request passes and be unforgeable where content is read.
- **Alternatives considered**: *A guard call at the top of every loader and
  action only* — workable, but one omission leaks; middleware plus the
  grant type makes omission impossible to compile or to reach. *A gate in
  `root.tsx`* — `react-routing.md` §4 keeps root to shell and providers.
  *`@react-router/serve`* — no `getLoadContext`, no body limits.
