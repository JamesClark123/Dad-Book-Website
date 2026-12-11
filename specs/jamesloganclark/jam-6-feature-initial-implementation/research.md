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
  the plain-HTTP local compose stack omits it so WebKit keeps the cookie).
  On `https://` origins the cookie is named `__Host-tms_session` (the
  browser then refuses any copy set by a sibling subdomain, and only that
  name is read); on plain HTTP it is `tms_session`. Expiry is set and
  checked on the database's clock; validation is one indexed read, with
  `last_seen_at` refreshed at most once a minute and expired rows pruned
  at sign-in rather than on every request. Every admin-gated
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
    for the rest of its window. Each attempt is counted **first**, by one
    atomic `INSERT … ON CONFLICT DO UPDATE … RETURNING` per bucket, and
    refused when that pushes a bucket over its cap — a read-only check
    followed by a later increment would let a concurrent burst pass the
    check before any of it was counted. Successes (and the
    expired-temporary-password outcome) give the attempt back. Separately,
    each server runs at most two Argon2 verifications at once and refuses
    (never queues) an attempt beyond that, so a burst spread over many
    sources can't monopolize libuv's thread pool.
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
    `X-Forwarded-For`. Three more operational rules go in the same notes,
    because each one quietly defeats FR-021 when broken:
    - **Every proxy must append, never overwrite.** nginx needs
      `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for`, not
      `$remote_addr`. With `TRUST_PROXY = 2` (e.g. Cloudflare → nginx →
      app), an overwriting inner proxy leaves one entry. That is fewer than
      N, so the socket address is used. That address is nginx's container
      IP, so every visitor shares one bucket, and 100 failures an hour
      lock **everyone** out, the owner included.
    - **Every hop, not just the app port.** For N ≥ 2, each inner proxy
      must be reachable only from the next proxy out. If nginx is reachable
      directly, a client can send `X-Forwarded-For: <victim>`, nginx
      appends the real address, and the entry 2 from the right is then the
      spoofed value: an attacker can evade the caps or get the owner's
      address blocked.
    - **The fallback is logged.** A request with fewer than N entries, or
      whose N-th entry from the right doesn't parse as an IP address, falls
      back to the socket address (never the raw string as a bucket key)
      and logs a rate-limited warning (at most one a minute, naming the
      entry count and `TRUST_PROXY`). Either case means the proxy chain
      is misconfigured.
    Counters are pruned opportunistically; recovering from throttling
    never needs deployment action.
- **Rationale**: Numbers and behavior are lifted directly from FR-021 and
  its edge cases. Postgres gives the required restart-survival and
  cross-server view with `INSERT … ON CONFLICT` upserts; no Redis needed.
- **Alternatives considered**: *In-memory token buckets* — violate "counts
  MUST NOT reset when a server restarts". *Redis* — second store, same
  objection as R5.

## R8. Image pipeline: sharp + WASM libheif for HEIC

- **Decision**: `src/libs/images` (`@tms/images`) wraps the pipeline in two
  stages. A cheap **pre-flight** runs on the main thread before anything is
  stored. The **decode/encode** stage runs in a separate image worker
  process, after the `processing` row exists.

  **Pre-flight** (main thread; reads headers only and decodes nothing).
  Every refusal here happens **before** the `processing` row is inserted, so
  a refused upload leaves no row behind ("nothing stored",
  contracts/http.md upload):
  1. Sniff the real content type (magic bytes); enforce the FR-016c
     allowlist (JPEG/PNG/WebP/AVIF/HEIC/HEIF, ICO for the site icon only)
     and the 20 MB cap (FR-016b).
  2. **Read dimensions from the header before decoding anything** and
     refuse oversize inputs with a message naming the limit. A 20 MB file
     can declare enormous dimensions (a HEIF grid, or a long-run PNG/WebP),
     and decoding it would exhaust the one container that also serves the
     public site. The limits are `MAX_HEIF_PIXELS = 64 MP` (64,000,000 px),
     because the WASM decode materializes full RGBA (step 10 has the
     budget), and `MAX_RASTER_PIXELS = 210 MP` for sharp-decoded formats,
     where libvips streams and JPEG shrink-on-load keeps memory bounded.
     **AVIF is the exception**: libvips decodes it through libheif, which
     materializes the whole picture like the HEIC path, so AVIF gets the
     64 MP HEIF cap (`rasterPixelLimit`; PR #3 review). sharp's header size
     is only the primary's, and libheif decodes an AVIF's alpha plane and
     grid tiles at their own sizes, so AVIF also goes through the walker
     below with `av01` in place of `hvc1` (PR #3 second review).
     Both sit above current phone and camera output (48 MP iPhone HEIC,
     ~63 MP iPhone panoramas, 50 MP Android HEIF, 200 MP phone JPEGs), so
     FR-016b's "straight from a phone or camera" holds. The 64 MP HEIF cap
     and the container memory it allows are an owner decision (step 10).
     - **Non-HEIF rasters**: `sharp(path).metadata()` on the upload's temp
       file (step 10), which reads only the header. sharp also gets `limitInputPixels` at the same
       cap (`MAX_RASTER_PIXELS`, or the HEIF cap for AVIF) as a backstop.
     - **HEIC/HEIF and AVIF**: a small ISOBMFF box walker (`ftyp`; `meta` → `pitm`,
       `iinf`, `iloc`, `iref`, `idat`, `iprp` → `ipco`/`ipma`). The primary
       item's `ispe` alone is **not** what libheif sizes its output from. A
       `grid` primary's canvas comes from the `output_width`/`output_height`
       in the grid item's own payload, and each tile is decoded at its coded
       HEVC size. Nearly every phone HEIC (all iPhone ones) is a grid. A
       file could declare a small `ispe` on a grid whose descriptor says
       30000×30000, with `dimg` pointing at one tiny tile many times, and
       libheif would try to allocate gigabytes inside WASM. So the walker:
       - checks only the items libheif decodes for display: the primary,
         its tiles, and its **alpha** auxiliary image. An `auxl` item is
         alpha only when its `auxC` type is `urn:mpeg:avc:2015:auxid:1`,
         `urn:mpeg:hevc:2015:auxid:1` or
         `urn:mpeg:mpegB:cicp:systems:auxiliary:alpha`, the ones libheif
         composites. libheif decodes the alpha of every item it decodes (a
         grid tile while it assembles the grid, the alpha item itself), so
         **every** alpha `auxl` that touches an item decoded for the
         primary (the primary, its tiles, its alpha, that alpha's tiles)
         must reference the primary alone; one that points at a tile,
         another alpha, itself, or the primary plus anything else is
         refused, because the pre-flight couldn't size what libheif would
         decode there (PR #3 second review: a 604 MP alpha under the AVC
         URN, and one on a grid tile, both passed and decoded at over
         1 GB). An alpha that touches none of those items, such as a `thmb`
         thumbnail's own alpha, is never decoded and is ignored (PR #3
         third review: refusing it turned away valid files that libheif's
         own encoder writes). Every other auxiliary item is ignored by the size and
         codec checks below, because libheif never decodes it here: Apple's
         HDR gain map (`urn:com:apple:photo:2020:aux:hdrgainmap`, on every
         iPhone 12-or-later photo, usually at a lower resolution), depth
         and portrait-matte maps, and `thmb` thumbnails. So are metadata
         items (`Exif`, `mime`). Treating every `auxl` as alpha would
         refuse every modern iPhone photo;
       - accepts a primary item only of type `hvc1`, or `grid` whose `dimg`
         references are all `hvc1` items. Anything else (`iovl`, `iden`,
         nested grids, non-HEVC codecs) is refused with the format message.
         An alpha item must have the same shape: an `hvc1` the size of a
         non-grid primary, or, for a grid primary, an `hvc1` or a grid of
         `hvc1` tiles whose output size equals the primary's (checked
         exactly like the primary's grid). For **AVIF** the same rules hold
         with `av01` for `hvc1` (an HEVC item in an AVIF, or an AV1 item in
         a HEIC, is refused). An `av01` item must carry `av1C` and is sized
         by its `ispe`: libheif 1.23 refuses, before decoding, an AV1
         sequence header larger than that (measured: a 4000² bitstream under
         a 512² `ispe` fails in 3 ms with "Security limit exceeded"). An
         `av01` alpha must equal the primary's size exactly, as libavif
         requires; a single `av01` primary keeps AVIF's 64 MP cap. The
         `heic-alpha` fallback below is not applied to AVIF, whose native
         decode its WASM measurement doesn't describe;
       - for a `grid`, reads rows, columns and output size from its payload
         (via `iloc`, from `idat` or the file). It requires the `dimg`
         count to equal rows × columns and be ≤ **1024**, all tiles to share
         one size, and `(columns − 1) × tile_w < output_width ≤ columns ×
         tile_w` (likewise for height). The primary's `ispe` must equal the
         grid's output size. Each tile's coded size must also be at most
         **4096 × 4096** (`MAX_HEIF_TILE_SIDE`). Phone encoders use 256- or
         512-pixel tiles, and the consistency check alone doesn't bound a
         1 × 1 grid's tile from above;
       - for every HEVC item it checks (the primary or each tile, plus the
         alpha item), reads the SPS from the item's `hvcC`. It first strips
         the emulation-prevention bytes (each `0x00 0x00 0x03` becomes
         `0x00 0x00`), since otherwise every field after the first escape
         is misread. It then reads the coded size
         (`pic_width_in_luma_samples`/`pic_height_in_luma_samples`, an
         exp-Golomb parse after `profile_tier_level`) and the **conformance
         window** that follows it (`conformance_window_flag` and the four
         offsets, scaled by `SubWidthC`/`SubHeightC` for the chroma
         format: `SubWidthC`/`SubHeightC` = 1/1 for `chroma_format_idc` 0
         (monochrome, common for alpha planes), 2/2 for 1 (4:2:0, what
         phones write), 2/1 for 2 (4:2:2)). `chroma_format_idc` **3**
         (4:4:4) is refused: its SPS carries an
         extra `separate_colour_plane_flag` before the size fields, and the
         walker only accepts what it was tested on. No phone writes it, but
         desktop tools' lossless HEIF export does (GIMP, `heif-enc -L`), so
         the refusal uses the colour refusal's code and "export it as JPEG
         and upload that" remedy (step 3), not a bare "unsupported
         format". The coded size is a multiple of the minimum coding block
         (8), so any image whose size isn't is legitimately cropped: a
         single-image HEIF at a non-aligned size, an edited and re-saved
         photo, an alpha plane. The **cropped** size must equal the item's
         `ispe`, and a mismatch refuses the file;
       - checks the pixel cap against what libheif allocates. For a grid,
         that is the output size (the primary `ispe`, which must equal it).
         libheif allocates the canvas at that size and decodes the tiles
         one at a time, each bounded by the tile limit above. For a single
         (non-grid) `hvc1` item, the primary or an alpha, libde265 decodes
         the whole picture into its own buffer and libheif copies it, so a
         single picture costs more per pixel than a grid. Its **coded** size
         (never smaller than `ispe`) is therefore capped lower, at
         `MAX_HEIF_SINGLE_PIXELS` = 35,651,584: HEVC level 6.2's
         `MaxLumaPs`. Phones and cameras switch to grids well below it,
         but desktop converters built on libheif + x265 (`heif-enc`,
         ImageMagick, GIMP) write one picture unless tiling is requested
         (signalling HEVC level 8.5, which has no size limit), so a
         40–60 MP camera JPEG converted to HEIC on a desktop is refused
         here. That refusal has its own code (`heic-single`) and message:
         "This HEIC is stored as one large picture, and HEICs stored that
         way can be at most 35.6 MP. Export it as JPEG and upload that."
         The 64 MP cap applies to grids.
         Padded tile area (tile count × tile size) is **not**
         compared with the cap: Apple's 512-pixel tiles overshoot the
         output by up to 511 pixels in each direction, so a ~63 MP iPhone
         panorama (e.g. 16000 × 3936 → 32 × 8 tiles = 16384 × 4096 =
         67.1 MP) would be refused. The consistency check already limits
         the padding to less than one tile row and column, and a file whose
         tiles don't fit its stated output is refused by that check, not
         by the cap.
       If the bundled libheif-js exposes libheif's own security limits
       (libheif ≥ 1.19 `heif_security_limits`), they are set to the same
       caps as a second line of defense. The walker doesn't depend on them.
     - **The walker's parsing invariants.** Pre-flight runs on the main
       thread, so a parser bug against admin-supplied bytes (a phished
       admin's included) would hang the whole site, not one job. The
       walker and the SPS reader therefore hold these invariants, all
       enforced as typed "unsupported format" refusals:
       - the walker is **iterative** (an explicit stack, no recursion);
       - the walker sees exactly what libheif sees. libheif reads the
         **first** of a duplicated box and ignores a structural box in the
         wrong place, so either could make the pre-flight check different
         items than the decoder decodes (PR #3 review: a second `pitm`
         naming a small tile while libheif's primary is a huge grid).
         Therefore `meta`, `pitm`, `iinf`, `iloc`, `iref`, `iprp`, `ipco`,
         `ipma` and `idat` may each appear **once**; an item id may appear
         once in each of `infe`, `iloc` and `ipma`; a grid may have one
         `dimg` reference and a primary one alpha item; and the structural
         boxes count only under their proper parent (`meta` at top level;
         `pitm`, `iinf`, `iref`, `iprp`, `iloc`, `idat` in `meta`;
         `ipco`/`ipma` in `iprp`; `infe` in `iinf`) — anything else is
         refused. Containers are descended only under their proper parent,
         so nesting is at most four boxes deep;
       - every box satisfies `8 ≤ size ≤ bytes remaining in its parent`.
         `size = 1` means a 64-bit `largesize`, which must satisfy
         `16 ≤ largesize ≤ remaining`. `size = 0` ("to the end") is allowed
         only for a top-level box, where it means to the end of the file.
         Every loop therefore advances by at least 8 bytes;
       - at most **10,000** boxes are visited per file. The walker
         counts its work (boxes visited plus bytes read) and returns the
         count with its result, so the fuzz tests bound it
         deterministically rather than by wall-clock time;
       - every count (`entry_count`, `item_count`, `ipma` association
         counts, `iref` reference counts, `hvcC` array and NAL counts) is
         checked against the bytes remaining, as count × the entry's
         minimum size, **before** the loop runs;
       - item references are resolved by id lookup in a map, and only
         these three shapes are followed: primary grid → its tiles,
         primary → its alpha, alpha grid → its tiles. Nothing else is
         followed, so no chain is longer than primary → alpha grid →
         alpha tiles. A self-referencing or cyclic `dimg` can't recurse,
         and it fails the "tiles are `hvc1`" rule;
       - the SPS reader works inside the NAL's own length,
         `sps_max_sub_layers_minus1` must be ≤ 6, and `ue(v)` refuses
         more than 31 leading zero bits (computing `2^n`, never `1 << n`,
         which is negative at 31), and more than **16** for the picture
         size and conformance-window fields;
       - the work after the walk is bounded too: each alpha item is checked
         once however many `auxl` references point at it, SPS and `ispe`
         results are cached per property, reads are capped at what a check
         needs (`ispe` 12 bytes, `auxC` 256), and every read is charged to
         a budget of twice the file size plus 4 MiB, beyond which the file
         is refused. (The reviewer's files — an 18 MB `auxC` behind 9,900
         `auxl` references, an alpha grid referenced 9,800 times — took
         54–87 s on the main thread before.)
       The ICO checks (step 4) are bounded by their 16 entries. The walker
       reads through a small positional-read interface
       (`read(offset, length)`), backed by the upload's temp file in
       production (step 10) and by a Buffer in tests.
  3. **Colour classification** (HEIC/HEIF, FR-016e). libheif-js doesn't
     expose the colour profile, so the same walker reads `colr`:
     - **Where**: the primary item's `colr`. A `grid` primary without one
       uses the first tile's. Apple and some other encoders attach `colr`
       to the tiles, and libheif falls back the same way. Reading only the
       primary would classify real iPhone HEICs as "no `colr`", and they
       would come out dull.
     - `nclx`: decided on the **primaries first**, since they set the
       gamut. BT.709 (1) passes through as sRGB; Display P3 (12, SMPTE EG
       432-1) is converted; **unspecified (2)**, as some Android encoders
       write, is treated like no `colr` (sRGB), not refused. Any other
       primaries (BT.2020, DCI-P3, …) are refused, even with an unspecified
       transfer. The transfer must then be an sRGB-compatible curve:
       unspecified (2), BT.709 (1), BT.601 (6, the same curve, written by
       some Android and camera encoders), sRGB (13) or BT.2020 10-bit (14,
       the BT.709 curve); PQ, HLG, linear and the rest are refused.
     - `prof`/`rICC`: the ICC bytes, identified as sRGB or Display P3 by
       their colorant tags (`rXYZ`/`gXYZ`/`bXYZ`) and TRC, within a
       tolerance.
     - **Both an ICC profile and an `nclx`**: the ICC takes precedence (as
       in libheif). The file is refused only when the two disagree (e.g.
       an ICC that says P3 next to `nclx` BT.2020 primaries).
     - No `colr`: sRGB, the HEIF default.
     - Any other colour space (BT.2020, PQ, HLG, an unrecognized ICC) is
       **refused** with a clear message ("this photo uses a colour format
       the site can't convert; export it as JPEG and upload that"), never
       silently mis-coloured (FR-016e). The refusal is logged with the
       colour parameters so support can be added if real uploads hit it.
  4. **ICO structure** (site icon only). Directory sizes are single bytes
     (0 means 256) and aren't authoritative, so every limit comes from each
     frame's **own** header:
     - Directory: `idReserved = 0`, `idType = 1`, 1–16 entries. Each
       entry's `dwImageOffset + dwBytesInRes` must lie inside the file and
       after the directory, and frames must not overlap.
     - PNG frames: the frame's `IHDR` must be ≤ 256×256. sharp later
       decodes it with `limitInputPixels: 65536`.
     - BMP/DIB frames: the frame's `BITMAPINFOHEADER` must have `biSize`
       ≥ 40, `biPlanes = 1`, `biWidth` 1–256, `|biHeight| / 2` 1–256 (the
       height covers the colour and AND-mask halves), `biBitCount` in
       1/4/8/24/32, and `biCompression = BI_RGB`, or `BI_BITFIELDS` at
       32 bpp with the standard BGRA masks — read after a 40-byte header
       or from inside a V2–V5 header (whose alpha mask, from V3 on, must
       be the standard one or zero); any other masks are refused rather
       than decoded as if they were BGRA. The palette may hold at most
       2^bpp entries. The expected length (header + palette × 4 +
       colour rows at a 4-byte-aligned stride + 1-bpp AND-mask rows at a
       4-byte-aligned stride) is computed, and the frame is refused when
       its byte range is shorter. The decoder (step 7) reads only inside
       those computed ranges.
  5. **Reserve a queue slot** in the image worker pool (step 10). When the
     bounded queue is full, or the server is shutting down, the upload is
     refused with "the server is busy processing photos, try again in a
     minute" (HTTP 503 + `Retry-After: 5`). That refusal is the server's
     safety valve. The library's uploader checks for a free slot before
     sending, so it rarely meets this refusal, and waits rather than
     showing it when it does (see "Upload order and acceptance" below).
     Only after
     steps 1–5 pass does the upload action insert the `processing` row and
     hand the job over. If the insert fails, the slot is released and the
     temp file deleted.

  **Decode/encode** (in the image worker process, step 10):
  6. HEIC/HEIF: decode the pixels with **`libheif-js`** (libheif compiled
     to WASM). Only the **`pitm` primary** is decoded: the decoder returns
     every top-level image, and the first is not necessarily the primary
     (PR #3 review: an unreferenced 15360×15360 grid ahead of a 512×512
     primary decoded at 2.17 GB). A file with no primary is refused. As a
     backstop against the pre-flight and libheif ever disagreeing, the
     primary's size must fit inside the size the pre-flight accepted
     (passed in the job as `accepted`, or re-checked in the worker when
     absent), allowing the 90° rotation and crop the HEIF transformations
     apply; it is checked on the image handle **before** anything is
     decoded, and again on the decoded image. libheif's
     `has_alpha_channel()` on the handle must also match the pre-flight's
     `hasAlpha` (carried in `accepted`), so an alpha plane the pre-flight
     never sized is refused before it is decoded. A mismatch fails the job. `heic-decode` was rejected because it returns bare RGBA and
     drops the colour profile. libheif applies the HEIF transformations
     (`irot`/`imir`) on decode, so HEIC pixels arrive upright and **EXIF
     orientation is not applied again** for HEIC. (Per the HEIF spec, the
     transformation properties are authoritative, and applying both
     double-rotates portrait photos.) **Display P3 → sRGB** (iPhone HEICs
     are P3, step 3) is an exact conversion done **in place** on the
     decoded RGBA buffer: linearize with the sRGB transfer (which P3
     shares), apply the D65 P3→sRGB 3×3 matrix, clip to gamut, and
     re-encode. The libheif image is freed before the pixels go to sharp,
     so at most one full-size RGBA copy exists outside WASM. This runs
     before the pixels reach sharp, because sharp assumes raw input is
     sRGB.
  7. ICO (site icon only) **bypasses the raster pipeline**, since libvips
     cannot decode ICO. **Every frame is decoded and re-encoded as a fresh
     PNG frame** in a new ICO:
     - PNG frames are decoded and re-encoded by sharp, which drops every
       ancillary chunk (`eXIf`, `tEXt`/`iTXt`/`zTXt`, `tIME`, …).
       Copying a PNG frame's bytes would keep its EXIF and GPS data.
     - BMP/DIB frames are decoded from their pixel data by our own decoder
       (1/4/8/24/32 bpp plus the AND mask, within the ranges step 4
       validated) and then encoded by sharp. A 32-bpp frame whose alpha
       bytes are **all zero** (icons written before alpha existed) takes
       its transparency from the AND mask, as Windows and browsers do;
       otherwise it would come out fully transparent.
     Trailing or non-frame data never survives. The result is stored as the
     `icon` variant alongside the private original, with no other
     derivatives, so the served variant is never a byte copy of any part
     of the upload. All other formats go to `sharp` directly.
  8. `sharp`: apply EXIF orientation (`.rotate()`, non-HEIC only), convert
     to sRGB (sharp converts from any embedded ICC profile, which covers P3
     JPEGs from phones), strip all metadata (orientation already applied),
     and emit derivatives.
  9. **Dimensions and derivatives.** The minimum is on **width only**,
     measured **after** orientation is applied (a 4000×300 sensor image
     rotated 90° is 300 wide), because the derivative ladder is
     width-based. A photo narrower than 320 px is **accepted**, since
     logos, wordmarks and PNG favicons are often 120–256 px. Its
     oriented width and height are recorded on the photo, and it is
     selectable **only as the logo or site icon**. The cover, headshot,
     About photos and share images need a width of at least 320 px; the
     picker hides narrower photos for those uses and the save re-checks
     (data-model.md: photo.width).
     The source is **decoded once** for the whole ladder, into an
     intermediate no wider than 2048 px (raw 8-bit, oriented, sRGB), and
     every rung is resized and encoded from it; decoding the full-size
     source once per rung cost about 65 s for a large AVIF (PR #3 review).
     An intermediate taller than 32,768 px is refused before decoding,
     since its widest WebP rung would exceed WebP's 16,383-px limit anyway.
     On the HEIC path the full-size WASM pixels are freed as soon as the
     intermediate exists.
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
  10. **Off the main process: one image worker process per job.** The
     decode/convert/encode run executes in a **child Node process** that
     `src/libs/images/src/pool.ts` starts with `child_process.fork` for each
     job, not in a worker thread. WASM libheif runs synchronously, so a
     decode on the main thread would stall every public SSR request, image
     response and `/healthz` probe for seconds (SC-007; a failed
     healthcheck could restart the container mid-upload). A process rather
     than a thread, because:
     - **Memory comes back after every job.** WebAssembly linear memory
       never shrinks, so a long-lived worker would keep its high-water mark
       (hundreds of MB) for the life of the server. A process that exits
       after its job returns all of it. Starting one (~0.2 s for Node plus
       sharp) is negligible next to a HEIC decode.
     - **Running out of memory kills the job, not the site.** At start the
       child raises its own `/proc/self/oom_score_adj` to 1000 (raising it
       needs no privilege). The write is **best-effort**: where the file
       doesn't exist (macOS and Windows, where developers run T013b) or the
       write fails, the child logs a warning and carries on. The child
       reports whether the write succeeded, and the `images-selftest` CLI
       (T003's smoke step, R13) fails unless it did, so the built image
       never silently loses this property. If the container reaches its cgroup memory
       limit, the kernel's OOM killer then picks the image process, the
       job is marked `failed_upload` with the out-of-memory message, and
       the public site keeps serving. A child that dies by `SIGKILL` we
       didn't send, or by `SIGABRT` (V8's heap-limit abort), and a WASM or
       libheif allocation failure inside the child, are all classified
       `out-of-memory`. `photo.error` stores a **fixed, user-facing
       message per failure kind** (`IMAGE_JOB_FAILURE_MESSAGES`); the raw
       library or process text is `ImageJobError.detail`, for the server
       log only, so temp paths and library internals never reach the
       admin UI. The child's environment is an allowlist (`PATH`, the temp
       dirs, `LD_LIBRARY_PATH`, `NODE_*`, `VIPS_*`), so the server's secrets
       (`DATABASE_URL`, …) are not passed to it. `RLIMIT_AS` is **not** used: V8
       reserves large virtual ranges for WebAssembly, so an address-space
       limit would break decoding without bounding resident memory. The
       child's JS heap is capped with `--max-old-space-size`. WASM and
       Buffer memory aren't covered by that, which is why the pre-flight
       caps are the real bound.
     - sharp's glibc requirement for worker threads (load sharp on the
       main thread before any worker does, so its shared library isn't
       unloaded when a worker exits) doesn't apply to a separate process.
     Concurrency is **1**: one image process at a time. At most 4 further
     jobs wait, each as a ≤ 20 MB temp file on disk; a 6th is refused at
     pre-flight (step 5).
     **Bytes cross the process boundary as files, never over IPC.**
     `child_process.fork` defaults to `serialization: 'json'`, which turns
     a Buffer into `{"type":"Buffer","data":[…]}`. For a 20 MB upload that
     is a ~70 MB string built synchronously on the main event loop, and a
     20-million-element array (≈ 160 MB+) inside the child's capped heap.
     `'advanced'` serialization still copies whole buffers through the
     pipe. So:
     - The upload's multipart parser streams the file part straight to a
       per-upload directory (an `uploadHandler`), so the main process
       never holds the 20 MB body. The directory is created with `mkdtemp`
       (mode 0700) under the pool's own root (below), and the file inside
       it always has the fixed name `input`. The client's filename is
       attacker-controlled and is never part of any path. The action owns
       the directory in a `try/finally` from `mkdtemp` until it hands the
       job over, and the handoff passes ownership to the pool. A parse that
       fails first (the parser's `MaxFileSizeExceededError`, the body
       limit's 413 abort, a client that disconnects mid-upload) therefore
       leaves no partial file behind.
       Pre-flight reads headers from that file (sharp `metadata()` by path,
       the walker through positional reads). The directory is the
       container's writable layer on disk, **not** a `tmpfs`, whose pages
       are charged to the container's memory limit.
     - IPC carries only small JSON: the job's directory, input path and
       parameters out, and back, for each derivative, its path, byte
       size, dimensions and content hash (plus the child's peak RSS and
       whether `oom_score_adj` was set). The child writes each derivative
       to a file in the job directory.
     - The parent reads the files **one at a time** into the `ready`
       transaction, so at most one file is in the main process at once.
       That file still costs more than its size: postgres-js sends
       parameters as text and encodes a `bytea` Buffer as `\x` plus hex,
       so the ≤ 20 MB original becomes a ~40 MB string and another ~40 MB
       in the outgoing message, about 100 MB transient in all, and the
       encoding runs on the main event loop. This is the main process's
       largest allocation in the upload path, so the parent measurement
       below spans this transaction against a real Postgres.
     - The job directory is deleted in a `finally` whether the job
       succeeds, fails or is refused.
     - **Each pool has its own temp root**, passed in explicitly like
       `workerPath` (`tmpRoot`), and the pool only ever deletes inside it.
       When it is created, it empties that root, since leftovers there can
       only come from a crash of the same owner. The server entry passes
       `os.tmpdir()/tms-images/server`, which only the one server process
       in the container uses. Tests and the `images-selftest` CLI pass a
       fresh `mkdtemp` root and remove it afterwards, so parallel Vitest
       files and a self-test run with `compose exec` beside a live
       server never touch each other's jobs.
     - The main process calls `sharp.cache(false)`, since it only reads
       metadata, so libvips' operation cache doesn't hold memory there.
     **The detached job's lifecycle.** The upload responds before the job
     runs, so nothing awaits the job inside a request. Each failure mode
     is handled explicitly:
     - **No unhandled rejections.** Node exits on an unhandled promise
       rejection, which would take the public site down, the failure this
       design exists to prevent. The continuation is
       `pool.run(job).then(storeReady, markFailed).catch(logJobError)`:
       a failure of `storeReady` (a DB blip, a serialization failure, the
       row gone) goes to `markFailed` too, and a failure of `markFailed`
       itself is caught and logged. The row is then left `processing` for
       the 15-minute sweep. The server entry also installs an
       `unhandledRejection` handler that logs, as a backstop rather than
       the mechanism.
     - **A per-job timeout.** With concurrency 1, a child that hangs (a
       WASM decode spinning on a bitstream that passed pre-flight, a
       deadlock in sharp) would block the queue forever. The pool
       `SIGKILL`s a job's child after `IMAGE_JOB_TIMEOUT_MS = 180_000`, a
       constant set well above a measured 64 MP decode (the coverage-free
       perf run asserts the budget fixtures finish within a third of it;
       see the memory budget below). The row becomes
       `failed_upload` with a typed `timeout` error, and the next job
       starts.
     - **Every failure write is conditional.** Like the `ready` flip,
       `processing → failed_upload` is
       `UPDATE … WHERE id = $1 AND status = 'processing'`, so a late
       failure can't overwrite what the sweep or an admin did to the row
       in the meantime.
     - **Shutdown drains jobs, not just the child.** The pool counts a job
       as live from its slot reservation (step 5) until its continuation
       settles: the action hands the continuation's promise to the pool
       with the job, and a reservation released without a job ends at the
       release. On `SIGTERM` the server entry, in order:
       1. closes the pool to new reservations (`pool.close()`; pre-flight
          then answers "busy"). From then on the pool reports **zero free
          slots**, so `queueSlotsFree` is 0 in the slot-check `GET` and in
          every upload response, even after step 2 empties the queue. An
          uploader with files waiting keeps polling that cheap `GET`
          instead of re-sending a 20 MB body that pre-flight would refuse.
          Once step 4 closes the listener, its next check fails as a
          network error, the queue pauses, and Resume reaches the new
          process;
       2. fails every queued job, and every reservation not yet handed
          over, as `interrupted` ("Processing was interrupted by a server
          restart. Upload the photo again."), so their continuations mark
          the rows `failed_upload` and delete the temp files;
       3. waits until **no job is live** — including a reservation made
          before the close whose `start()` comes after it, so its
          `markFailed` and temp-file removal finish before `sql.end()` —
          and for every live job's continuation to settle, killing the
          running child at 20 s (marked the same way), so a job whose
          child has already exited still finishes its `ready` transaction.
          HTTP is **still served** during this step, so the public site
          doesn't answer the proxy with refused connections for the whole
          drain;
       4. stops accepting connections (`server.close()` plus
          `server.closeIdleConnections()`) and **awaits** its callback, so
          in-flight requests (an SSR loader's second query, an admin save,
          a sign-in) finish against a live database pool;
       5. ends the database pool (`sql.end()`) **last**, then exits.
       A hard deadline exits at 27 s whatever is still open (an upload
       still streaming over a slow link, say), inside Compose's
       `stop_grace_period: 30s` (T026). A row that deadline cuts off is
       left `processing` for the sweep. The admin sees interrupted rows as
       failed at once, instead of polling a "processing" row for
       15 minutes.
     - **No orphaned children.** The child exits when its IPC channel
       disconnects (`process.on('disconnect', …)`), so a crashed or
       restarted parent (dev watch restarts, Vitest teardown) never leaves
       a ~700 MB process behind.
     - **A job settles exactly once, and a failed fork can't wedge the
       pool.** The child exits only from `process.send`'s callback, and the
       pool settles a job on the child's `'close'` (after the IPC channel
       drains), so a large reply is never lost to the exit. A `fork()` that
       throws synchronously, or an async spawn error (no process, so no
       `'exit'`), settles the job as `crashed` at once; either way the slot
       is freed and the next job starts, and no exception escapes an event
       handler.
     The pool takes an explicit `workerPath` (no
     implicit default): the server entry passes the bundled
     `dist/images-worker.js` (R13), and tests and the E2E fixture script
     pass the TypeScript source run through `tsx`
     (`execArgv: ['--import', 'tsx']`). The server entry creates the pool
     and hands it to actions through load context (R17), so the React
     Router server build never constructs a worker itself.
     **Memory budget, measured rather than estimated.** A rough peak at the
     64 MP cap: the 20 MB input plus decoded 8-bit 4:2:0 planes (≈ 100 MB)
     and RGBA (≈ 256 MB) inside WASM, the RGBA handed to sharp (≈ 256 MB),
     and sharp's working set. That is about 0.7 GB for the image process.
     The main process (SSR, postgres-js, the hex-encoded original in the
     `ready` transaction) is expected to add about 0.25 GB, and that share
     is measured too, not assumed. T013b runs **two** synthetic HEICs
     through the real worker process, one per allocation shape: a grid of
     exactly `MAX_HEIF_PIXELS` built from 4096-pixel tiles, and a single
     `hvc1` of exactly `MAX_HEIF_SINGLE_PIXELS`. Each carries a
     **full-size alpha of the same shape** (a grid alpha on the grid, a
     single `hvc1` alpha on the single picture), because libheif decodes
     the alpha into its own canvas (≈ 64 MB at 64 MP) that is live during
     the RGBA conversion, so an image with alpha is the worst accepted
     case of each shape. Before exiting, the child
     reports its peak RSS (`process.resourceUsage().maxRSS`), and the test
     fails if either exceeds `HEIF_PEAK_BUDGET_MB = 700`. The larger of
     the two is the image peak. If a fixture with alpha can't fit the
     budget, the fallback is a pre-flight cap on HEICs **with an alpha**,
     set per fixture (alpha HEICs come from exports of transparent PNGs,
     not cameras): if the grid fixture is over, alpha is refused on grids
     above `MAX_HEIF_SINGLE_PIXELS`; if the single-picture fixture is
     over, alpha is refused on single pictures above a lower size that
     T013b measures to fit (the "above 35.6 MP" rule alone would not
     cover it, since that fixture is exactly 35.6 MP). When the fallback
     is taken, T013b replaces each over-budget fixture with two that must
     each fit the budget, the same shape **without** alpha at the cap and
     the shape **with** alpha at the new threshold, and the largest
     remaining fixture is the image peak. Either refusal
     uses its own code, `heic-alpha`, and message: "This HEIC has a
     transparent background and is too large to process with it (over N
     megapixels). Export it smaller than N megapixels, or as WebP, and
     upload that." (N is the smallest alpha threshold in force, since the
     code is fixed and the admin can't tell a grid from a single picture;
     implementation should lead with "smaller", WebP being secondary, see
     T051's note.) (Not JPEG, which drops the transparency, and not PNG,
     which at this size is usually over the 20 MB limit. WebP keeps the
     alpha and is on FR-016c's list.) The code exists only if CI shows the fallback is
     needed, and the PR's HEIC sign-off item names it as a conditional
     refusal. The timing measurements are kept out of
     the per-PR suites, which run under v8 coverage on shared runners
     where wall-clock gates flake. A `*.perf.test.ts` file per package,
     run by a `test:perf` script with coverage off in T003's nightly
     `perf` workflow, asserts that each budget fixture finishes within a
     third of the job timeout (`@tms/images`), and records the
     **parent's** RSS delta and event-loop delay
     (`perf_hooks.monitorEventLoopDelay`) across the pre-flight, handoff
     and `ready` transaction of a 20 MB upload against test Postgres with
     the real postgres-js client (`@tms/web`), failing at a p99 delay of
     50 ms or more. If that delay or delta comes out too high, the
     original is streamed into its `photo_blob` row with `COPY … FROM
     STDIN` instead of being bound as a parameter, an implementation-phase
     change behind the same T019 function. T003's smoke step records the
     built container's idle memory (cgroup `memory.current` after boot
     and a few public requests). The T062 deployment notes state the
     container floor from the **sum of the measured numbers**: idle main
     process + parent `ready`-transaction delta + image peak + 15%
     headroom. At the 64 MP cap that is expected to be
     **≥ 1 GB**, and T062 states the measured figure if it comes out
     higher. A 100 MP cap would
     put the image process alone at roughly 1–1.4 GB and need a ≥ 2 GB
     container. The pair (64 MP with ≥ 1 GB, the working default, or
     100 MP with ≥ 2 GB) is an **owner decision** flagged in the PR.
  **Upload order and acceptance** (contracts/http.md upload): stream the
  file to its temp file → pre-flight (steps 1–5) → insert and commit the
  `processing` row → hand the job (its temp file path) to the pool →
  **respond at once**. The response doesn't wait
  for processing. A synchronous response would sit behind up to four
  queued HEIC decodes and run into the TLS proxy's read timeout (nginx's
  default `proxy_read_timeout` is 60 s). The admin would then see an error
  for an upload that later turns `ready`, and a retry would create a
  duplicate. The photo library lists the row as processing (FR-016c).
  - **Multi-select waits for the queue instead of failing.** Each request
    now finishes in roughly the upload time, while the queue drains at
    the decode time (several seconds per 12–48 MP HEIC). So uploading one
    file at a time no longer keeps a multi-select under the queue limit:
    ten iPhone photos would fill the worker and its 4-slot queue by the
    fifth file. The library's uploader therefore sends selected files one
    at a time (one request in flight per tab) **and checks for a free
    slot before sending**, so a busy server costs a short wait, not a
    re-sent 20 MB body:
    - Every upload response returns `queueSlotsFree` (read from the pool
      in load context). Before the first file, and whenever the last
      response showed 0, the uploader checks for a free slot with its own
      `fetch()`: a `GET` of the same
      resource route, `/admin/photos/upload`, with the uploader's header
      and `redirect: 'manual'`, answered `{ ok, code, queueSlotsFree }`.
      It repeats that check every 2 s while files are waiting and the tab
      is visible, and sends the next file only when a slot is free. The
      library's route revalidation plays no part in the queue.
    - A "busy" 503 now means another tab or admin took the slot first.
      It counts as busy **only** when its JSON body says `code: "busy"`.
      It isn't shown as an error: the uploader keeps that file and the
      rest client-side, shows "Waiting for the server… (N photos left)",
      waits `retryAfterSeconds` (else `Retry-After`, else 5 s), and then
      applies the same free-slot check before resending.
    - Only after **5 minutes** of waiting for one file (the queue isn't
      draining, e.g. a long run of uploads from another admin) does it
      show the busy message. That time counts only while the tab is
      visible, so a phone tab returning from the background doesn't trip
      it at once.
    - **The queue lives in a module-level store**
      (`src/pages/admin-photos/upload-queue.ts`), not in the library
      route's component state, and the library renders the store's
      pending list. A revalidation that throws (a deploy, a proxy 502,
      the store-health 503) renders the route's `ErrorBoundary`, and a
      session that ends mid-batch redirects a revalidation to sign-in.
      Neither destroys the store, and neither is a navigation that a
      blocker would see. The queue keeps its files across in-app
      navigation, so there's no `useBlocker` prompt. While the list isn't
      empty, the store registers a `beforeunload` prompt, so closing or
      reloading the page doesn't silently drop them. Its lifecycle:
      - **Server rendering.** Importing the module has no side effects.
        The store is created lazily in the browser on the first enqueue,
        and only then touches `window` (`beforeunload`,
        `visibilitychange`). Components read it through
        `useSyncExternalStore`, whose `getServerSnapshot` returns an
        empty queue, so SSR of `/admin/photos` neither throws nor shares
        state between requests, and hydration matches.
      - **The library isn't mounted.** The store keeps sending in the
        background across in-app navigation, and keeps each file's
        outcome (a refusal such as `pixels`, the busy message, a pause)
        until the library shows it. Route revalidation is not the
        store's job: it emits a "settled" event per upload, and the
        library subscribes while it's mounted and revalidates itself.
        Elsewhere in the admin panel, a compact status line in the admin
        chrome (`admin.tsx`'s page) shows "N photos waiting to upload"
        (or "paused") with a link to the photo library.
      - **The session ends mid-batch.** The library's next revalidation
        is redirected to `/admin/sign-in`, so the admin no longer sees
        the queue. The sign-in page reads the same store, and while it
        holds files it says "N photos are waiting to upload. Sign in,
        then open the photo library and press Resume." Sign-in is a
        client-side submission, so the store survives it, and the admin
        chrome's status line links back to the paused queue from
        wherever sign-in (or a forced password change) lands. No
        redirect target is taken from the request, so there's no open
        redirect.
      - **Sign-out and a different admin.** Signing out clears the
        store. While files are waiting, the sign-out button first asks
        "N photos haven't uploaded yet. Sign out and discard them?",
        adding "(The photo uploading now may still appear in the
        library.)" while one is in flight: clearing aborts that request,
        but can't recall a row it already committed. The store also
        records the account id that enqueued its files (the admin layout
        loader's `adminId`, T046). If a different
        admin's session is in use, from a sign-in in this tab or
        another, the store is cleared, with a notice, instead of
        offering Resume under the new session. The server checks this on
        every slot check and upload, before reading the body: the
        uploader sends the recorded id as `X-Upload-Account`, and a
        different or missing one is refused with a 409 JSON
        `account-changed` (T051; contracts/http.md).
    - **Anything outside the contract pauses the queue.** A response the
      action never produced (a non-JSON body, a proxy 5xx, a 403 origin
      refusal), a network failure, a 401, or an opaque redirect (the
      session ended) on an upload or a slot check stops the queue with
      every unsent file still listed. It shows "Couldn't reach the
      server" or "Your session has ended. Sign in again, then press
      Resume" (the same tab works, because the store survives sign-in),
      with a **Resume** button that restarts from the free-slot check.
      The file that was being sent depends on why the queue paused. A
      401, a 403, an opaque redirect or a JSON `unavailable` 503 (the
      store-health guard, which also pauses, with "The site's database
      is unavailable") is refused before the body is read, so that file
      is re-sent on Resume. After a network failure,
      a proxy 5xx or a non-JSON body, though, the server may already
      have committed its `processing` row and only the response was
      lost. That file is marked "May already be uploaded. Check the
      library." and Resume leaves it out unless the admin adds it again.
      A refusal inside the contract
      (`type`, `pixels`, …) shows that file's message and moves on, and a
      413 shows FR-016b's message for that file, as before.
    The busy refusal stays the server's safety valve rather than something
    a normal multi-select hits.
  - **The uploader's transport is `fetch()`, not `useFetcher`.** It needs
    the HTTP status (a 413 from the body limit is an HTML page that React
    Router's data decoding can't read) and the retry delay. It posts to
    `/admin/photos/upload` with an `X-Requested-With: tms-uploader`
    header and gets one JSON contract on every outcome the action
    produces: `{ ok, code, photo?, queueSlotsFree, retryAfterSeconds? }`,
    with the retry delay in the body as well as in `Retry-After`. Two
    JSON answers come from before the action and have no
    `queueSlotsFree`: 409 `account-changed` and the store-health guard's
    503 `unavailable` (no retry delay; it pauses for Resume). The client classifies
    by the JSON `code` first and the status second. Every
    other outcome is classified as above. After each settled upload, the
    store emits a "settled" event, and the library, while it's mounted,
    calls `useRevalidator().revalidate()` so the new row is listed; a
    failure of that revalidation doesn't touch the queue.
  - **Everything else gets post/redirect/get.** `admin.photos.upload.ts`
    is a resource route, so answering a browser's document POST with data
    would show the admin a raw payload. Only a request carrying the
    uploader's header gets JSON (a `GET` without it gets 404). Any other
    POST (no JavaScript, before
    hydration, or a browser or proxy that omits Fetch Metadata headers)
    gets a **303**: to `/admin/photos?uploaded=1` on success, or to
    `/admin/photos?uploadError=<code>` on a refusal, where `<code>` is
    one of a fixed set (`too-large`, `type`, `pixels`, `heic-single`,
    `colour`, `icon`, `busy`, `invalid`, `too-tall`, plus `heic-alpha` only
    if the alpha fallback above is taken). `too-tall` refuses a photo whose
    widest WebP rung would be taller than WebP's 16,383 px limit ("too tall
    and narrow for the site; crop it"): raster types at pre-flight, HEIC/HEIF
    in the worker after decode (its pre-flight `ispe` is before rotation). The library renders that code's FR-016b/c message
    and never reflects free text from the URL. Once hydrated, the route
    drops `uploaded` and `uploadError` with a `replace` navigation, so a reload or
    Back→Forward doesn't show the banner again.
  - **Polling.** While any row is `processing`, the library revalidates
    every 2 s (`useRevalidator`), but
    only while `document.visibilityState === 'visible'`. It resumes on
    `visibilitychange`. The loader returns `pollWhileProcessing`, true
    when a `processing` row is younger than the sweep's 15-minute window
    by the **database's** clock **or** is one the pool still holds (its
    id is in `pool.activeIds()`, the live ids the sweep skips), and
    polling for processing rows stops
    when it is false. A tab left open across a restart therefore doesn't
    poll for 15 minutes, a phone with a wrong clock can't stop
    polling too early or keep polling forever, and a live job that runs
    past 15 minutes is still polled until it settles. Without JavaScript,
    the page says to refresh.
  When the job finishes, the action's un-awaited
  continuation stores the result: all the photo's bytes (original and
  derivatives) are written **in one transaction together with the
  `processing → ready` flip**, which is conditional on the row still being
  `processing` (data-model.md photo transitions). When the job fails (a
  decode error, an out-of-memory kill, a timeout, a crashed worker), the
  row is set to `failed_upload` with the error, conditionally on it still
  being `processing`, and the library shows it. A crash of the
  whole server leaves a listed `processing` row with no bytes, never an
  unlisted orphaned original, and the staleness sweep marks it
  `failed_upload` so the admin can remove it (FR-016). The sweep skips
  every photo the live pool still holds (`pool.activeIds()`, exact with
  one server process): with a 180 s job timeout and 4 jobs waiting, a
  legitimate job can finish close to 15 minutes after its row was
  created, and the sweep must not fail a photo that is only waiting its
  turn.
- **Rationale**: `sharp`'s prebuilt libvips does **not** decode HEIC
  (HEVC patent licensing), so plain sharp silently fails iPhone uploads,
  which is the exact risk the spec's "budget for it" note flags. WASM
  libheif needs no custom native build, which keeps the Dockerfile simple
  and multi-arch. In our own container the decode cost (a few seconds and
  a few hundred MB peak for a 48 MP photo) is acceptable and documented,
  because it runs in a separate image process, the main process stays
  free, and the memory goes back when the job ends; FR-016c's "processing"
  indicator covers the wait. FR-016e's "keep colour appearance" is the
  reason the colour profile is read and converted explicitly rather than
  trusted to a decoder that drops it.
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
  seconds per HEIC (SC-007, `/healthz`). *A long-lived `worker_threads`
  pool* (this plan's previous choice) — WASM memory never shrinks in a
  long-lived thread, an out-of-memory takes down the whole process and the
  public site with it, and sharp needs special loading order for threads.
  *Trusting the primary `ispe` for the HEIF cap* — bypassable with a grid
  descriptor or HEVC tiles that disagree with it (step 2), which is why
  the grid, tiles and SPS are checked for consistency with it. *Capping
  padded tile area (tile count × tile size)* — refuses ~63 MP iPhone
  panoramas that the cap is meant to admit, and isn't what libheif
  allocates (step 2). *Passing the upload's bytes over `fork` IPC* —
  JSON serialization stalls the main event loop and inflates the child's
  heap (step 10). *Moving pre-flight into the image process* — every
  upload would then wait for a process start and the single job slot
  just to be refused; the walker's invariants (step 2) bound its main-thread
  cost instead. *Waiting for
  processing in the upload response* — proxy read timeouts and duplicate
  retries (above). *Running pre-flight checks in the worker* — every
  refusal would leave a `processing` row behind that later turns
  `failed_upload` and needs removing by hand.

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
  with bold/italic and links. Both allow line breaks (`hardBreak`,
  rendered `<br>`): Shift+Enter, and the single line breaks text pasted
  from an email or a document carries — without them a paste would glue
  lines together or be refused at save. Each editor's node set matches its
  server schema exactly (the short-bio editor's document holds one
  paragraph, so Enter adds nothing, and pasting several paragraphs keeps
  them all as one paragraph joined by line breaks), so the editor can't
  produce a document the server refuses. Stored as ProseMirror JSON;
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
  step afterwards. **esbuild** bundles five entries
  (`--platform=node --format=esm`):
  - the server entry `src/server/main.ts` (R17) → `dist/main.js`;
  - the image worker `@tms/images`' `src/worker.ts` (R8 step 10) →
    `dist/images-worker.js`. Vite's SSR build doesn't emit a separate
    entry for a file that is only started with `fork`, so without this
    step every upload in the built image would fail when the worker
    starts, while dev and Vitest (TypeScript sources) still passed;
  - `src/cli/seed.ts` → `dist/cli/seed.js`;
  - `src/cli/recover.ts` → `dist/cli/recover.js`;
  - `src/cli/images-selftest.ts` → `dist/cli/images-selftest.js`, which
    runs two embedded tiny fixtures (a JPEG and a HEIC grid) through the
    pool with the same `dist/images-worker.js` the server uses (and its
    own `mkdtemp` temp root, so it never touches a live server's jobs), and exits
    0 only if both produce derivatives **and** the worker reports that its
    `oom_score_adj` write succeeded (R8 step 10). It reads no env and
    touches no database.
  The `@tms/*` workspace packages are inlined, so the pruned runtime image
  needs no TypeScript sources. Native and WASM dependencies (`sharp`,
  `@node-rs/argon2`, `libheif-js`) and `postgres` stay external and come
  from the pruned production `node_modules`. In the built image, CI
  smoke-runs `node dist/cli/seed.js` with no seed variables and asserts
  exit code 2, then runs `node dist/cli/images-selftest.js` and asserts
  exit code 0. A broken bundle or a missing worker entry then fails the PR
  that introduces it, not T056 several stacks later.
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
  the submitted phrase server-side (trimmed, case-insensitive), inside
  the same locked transaction that switches the site off — so "has this
  site ever launched?" is read from the locked row, and a first launch
  committed concurrently can't let an unconfirmed "off" through. A missing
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
    The in-use check runs for **every** status, not only `ready`. It is
    one query, and it makes a retry safe by construction.
    There is no persisted `removing` state, because an uncommitted status
    is visible to no one and a committed one could strand a photo if the
    process died before the delete. If the transaction fails it rolls
    back whole, so every version still exists and nothing is half-removed.
    A **separate** follow-up transaction then marks the photo
    `remove_failed` with the error. Between the two transactions another
    admin may save a list that references the photo (it is still `ready`,
    so that save passes). The marking transaction therefore locks the row
    `FOR UPDATE`, re-runs the in-use check, and updates conditionally
    (`UPDATE … WHERE id = $1 AND status = $prior`). If the photo is now in
    use, it stays at its prior status and the admin sees the usage-list
    refusal instead. A `remove_failed` photo is unselectable, and its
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
    **Both hashes are taken over the same normalized representation.**
    The loader hashes a DB value and the action hashes raw form data, and
    those differ for untouched fields unless both pass through one
    normalizer: `subtitle = NULL` renders as `""`; lists are stored as
    jsonb but posted as one input per cell (`field_retailerLinks.0.url`,
    …, under an empty `field_retailerLinks` marker, so removing every row
    still posts the list); and TipTap
    re-serializes stored ProseMirror JSON with default attributes and
    normalized marks. Each form therefore has one field-kind table, and
    `@tms/domain` owns the normalizer per kind (`normalizeField(kind,
    value)`):
    - text: trimmed, `""` → `null` (emails also lower-cased);
    - lists: parsed into an array of objects with a fixed key order, each
      string trimmed, rows with every value empty dropped;
    - rich text: parsed against the bio schema (R10) and re-serialized
      (`Node.fromJSON(schema, json).toJSON()`), which fills default
      attributes and orders marks canonically. The save stores this
      normalized form, so the DB value is canonical already;
    - photo references: a UUID or `null`; a value that isn't a UUID is
      refused as a field error ("That photo is no longer available")
      before any diffing, so it never reaches a `::uuid` cast.
    **Shape checks come before the diff and are field errors**: a bio the
    schema refuses carries `parseBio`'s message under that bio's field,
    unreadable JSON is a field error, and `errors.form` is kept for
    form-level refusals (launch clear-protection, a save that failed).
    **A field absent from the submission is skipped, never cleared**;
    only a submitted empty value clears. Every rendered form submits every
    field, so this only matters for partial posts (a script, a future
    client), which therefore can't silently erase what they didn't send.
    The loader hashes `normalizeField(kind, fromRecord(record))`, and the
    action hashes `normalizeField(kind, fromFormData(formData))`. A
    round-trip test (`fromFormData(render(fromRecord(x)))` normalizes to the
    same value as `fromRecord(x)`) runs for every field kind, so an
    untouched field can't hash differently from what was loaded.
    **The hashes must stay paired with the inputs across `useFetcher`
    saves.** An `orig_<field>` must always be the hash of the value that
    field's input was initialized with in the DOM right now, never of
    loader data refreshed independently of it. After a fetcher action,
    React Router revalidates the loaders but keeps the form mounted, and
    the visible inputs are uncontrolled (`defaultValue`), so they keep
    what the admin sees. Either naive way of rendering the hidden inputs
    then breaks FR-013b on the **second** save from a tab:
    - Hidden inputs that follow loader data: tab B saves title "C", tab A
      saves the subtitle, revalidation sets tab A's `orig_title` to
      hash("C") while its title input still shows "A", and tab A's next
      save writes "A" over "C".
    - Hidden inputs frozen at mount: tab A saves title "A" → "B", but
      `orig_title` stays hash("A"), so every later save from that tab
      rewrites the title and clobbers newer titles from other admins.
    So each edit form keeps one **snapshot**: the field values it
    rendered and their hashes, taken together from loader data when the
    form mounts and never re-read from revalidated loader data. The
    action returns `savedHashes`, the normalized hash of each field it
    **wrote** (from `changedFields()`). On a successful fetcher response
    the form replaces exactly those entries in its snapshot, which are
    now what those inputs show, and leaves every other entry alone. A
    save is all-or-nothing (contracts/http.md Error semantics): a
    validation failure writes nothing and returns no `savedHashes`, so it
    changes no entry.
    The snapshot is re-taken only when the form remounts, i.e. a
    navigation away and back or a reload, when values and hashes come
    from the same loader data again. A no-JS document POST re-renders the
    whole page from fresh loader data, so values and hashes stay paired
    there as well; a refused one also returns the readable submitted
    values with their posted `orig_<field>` hashes (`submitted`), and the
    form re-renders those over the loader data, so nothing typed is lost.
    **The forms work before hydration and without JavaScript**: each is
    server-rendered as `<form method="post">` whose inputs carry the wire
    names above (`field_<name>`, the list cells, hidden `orig_<name>`
    inputs from the snapshot, and each bio's JSON in a hidden
    `field_<name>` input), so a native submission posts exactly what the
    JavaScript save sends, to the same action. Without JavaScript the bios
    can't be edited (TipTap is client-only) and post unchanged; every other
    field can be. On hydration the form adopts any value typed into the
    server-rendered inputs before it hydrated, so React doesn't revert it.
    The JavaScript save stays on top (it `preventDefault`s the native
    submit). While the form holds unsaved edits, leaving asks first
    (`beforeunload`, and `useBlocker` for in-app navigation); "Saved."
    shows only while the values still equal what was saved.
    One shared hook (`useEditFormSnapshot`, T046) owns
    this for all three edit forms, so no form renders `orig_<field>` from
    loader data directly.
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
  code 2, and the bundled image self-test and asserts exit code 0 (R13). Husky pre-commit runs the fast subset per Rule V.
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
  every-PR E2E stays deterministic. The same workflow runs
  `pnpm -r run test:perf`: the image pipeline's timing measurements
  (R8 step 10), in `*.perf.test.ts` files that the coverage-gated
  `test:unit`/`test:integration` runs exclude, run with coverage off.
  Both workflows give `test:integration` and `test:perf` the same test
  Postgres, a `postgres:17` workflow service container. The compose
  `postgres` service publishes no host port (T014), so tests run on the
  runner can't reach it.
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
  build"). It exists for the things `@react-router/serve` can't do:
  - **`getLoadContext`**: hands each request a `RouterContextProvider`
    carrying the socket's remote address (for R7's source derivation), a
    per-request CSP nonce, and the image worker pool (R8 step 10), which
    `main.ts` creates once with `workerPath` set to the bundled
    `dist/images-worker.js`.
  - **Request-body limits**, enforced before React Router sees the
    request (below).
  - **Security headers on every response.** React Router calls
    `entry.server.tsx` only for **document** requests. `.data` responses,
    resource routes (`/images/*`, `/favicon.ico`, `/robots.txt`, the admin
    image route) and Express's own responses (static assets, 413s) never
    pass through it. So an Express middleware that runs first sets
    `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and
    `Referrer-Policy: strict-origin-when-cross-origin` on **every**
    response, and `app.disable('x-powered-by')` drops Express's banner.
    `nosniff` matters most on the image routes, which serve bytes derived
    from uploads. Only the nonce CSP is set in `entry.server.tsx`. Each
    header is set in exactly one place, because the adapter may append
    response headers rather than replace them, and a duplicated CSP is
    enforced as the intersection of both.
  - **Static assets**, split as in React Router's Express template:
    `app.use('/assets', express.static('dist/client/assets', { immutable:
    true, maxAge: '1y' }))` for Vite's content-hashed files, and a short
    `maxAge` (1 h) for the rest of `dist/client`, which holds `public/`'s
    unhashed copies. Nothing the app serves dynamically lives in
    `public/`. The bundled default favicon is imported by the
    `[favicon.ico]` route, and `robots.txt` is a route too. Otherwise
    `express.static` would answer `/favicon.ico` before React Router, the
    configured site icon would never appear, and the default would be
    pinned in browsers. A build check fails when `public/` contains
    `favicon.ico` or `robots.txt`.
- **Decision — request-body limits** (the single container also serves
  the public site, so an unauthenticated multi-GB POST must never be
  buffered):
  1. **Global cap at the server entry**, before routing: an upload may
     carry at most **21 MB** (FR-016b's 20 MB file plus multipart
     overhead), and every other request at most **256 KB**, which is ample
     for the largest admin form (two rich-text bios). The upload allowance
     is keyed on the **normalized** path, not a literal string, because
     the hydrated UI may not post to the literal path. Single fetch sends
     a client-side route-action submission to `<path>.data`, and React
     Router matches case-insensitively and with a trailing slash. The
     normalization lower-cases and percent-decodes the path, drops the
     query string, strips one trailing `.data`, and strips trailing
     slashes. A `POST` whose normalized path is `/admin/photos/upload` gets
     21 MB. Anything the normalization misses fails safe, with the smaller
     cap. That includes a path that fails to decode:
     `decodeURIComponent` throws `URIError` on a malformed escape such as
     `%E0%A4%A`, so the normalizer catches it and returns no match (256 KB
     cap), rather than letting it become a 500 with a stack trace. A `Content-Length` over the cap gets **413** at once and the
     body is never read. Bodies without a declared length (chunked) are
     wrapped in a byte-counting stream that aborts with 413 the moment the
     cap is crossed.
  2. **Authentication and the CSRF origin check run before the body is
     read.** They live in route middleware (below), which runs before any
     action and reads only headers and the cookie. Only then does an
     action call `request.formData()`/the multipart parser. Sign-in is
     unauthenticated by nature and relies on the 256 KB cap plus its
     origin check.
  3. **Uploads stream through a multipart parser** with hard limits:
     `@remix-run/multipart-parser`'s streaming `parseMultipartRequest`
     (its `/future` entry, version pinned) pipes the file part straight
     to the temp file — `parseFormData` from `@remix-run/form-data-parser`
     was replaced because it collects each part in memory before the
     handler runs — with `maxFileSize: 20 MB`, one file, 8 parts, 8 KB
     part headers, and a 16 KB cap on non-file fields. Anything over the
     file limit is refused with FR-016b's message, every other parser
     limit as `invalid`, before the pipeline runs. An in-flight gate
     admits at most 2 bodies at once and refuses the rest `busy` before
     reading them.
  4. **FR-016b's message for files over 21 MB.** A 413 sent while the
     browser is still sending a large body usually reaches the page as a
     connection reset or a failed `fetch`, not a readable response, so the
     server alone can't deliver "a clear message stating the limit":
     - The upload UI checks `file.size` against `MAX_UPLOAD_BYTES` before
       sending anything and shows FR-016b's message ("This photo is
       larger than 20 MB…"). That is the only reliable path. The constant
       comes from the side-effect-free `@tms/images/limits` subpath, so the
       client bundle doesn't pull in sharp.
     - A 413 status or a network failure on an upload request is mapped
       to the same message.
     - Without JavaScript, the file input shows "Maximum 20 MB" next to it,
       and the server's 413 for the upload path is a small HTML page that
       states the limit and links back to `/admin/photos` (other paths get
       a plain-text 413). The browser may still show a reset, which is why
       the visible hint is there.
     - Behind nginx, an over-limit body gets nginx's own 413 page. T062
       suggests an `error_page 413` that states the limit.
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
  - **The `_site.tsx` layout's own loader is covered too.** It feeds the
    holding page (the author's name) and, for full pages, the header and
    footer chrome (T040–T042): logo, author name, nav with "Buy the Book"
    depending on retailer links, copyright, contact email, social links,
    newsletter URL. If it read chrome unconditionally and left the
    holding-vs-full choice to the component, all of that would be
    serialized into the holding page's hydration payload and served by
    `/_root.data` and `?_routes=routes/_site` before launch. Its return
    shape is fixed per decision:
    - `holding` / `unavailable` → exactly `{ decision, authorName }`, read
      by a dedicated narrow reader (`readHoldingView()`), which returns
      only what the holding page shows. The site icon needs no data: it is
      always `/favicon.ico`.
    - `full` → `{ decision, chrome }`, with the chrome read by
      grant-taking readers (`readSiteChrome(grant)`).
  - **The document head on gated requests.** In React Router the leaf
    route's `meta` replaces its ancestors'. On a gated request each
    `_site` child's `meta` must itself emit the holding head: the holding
    `<title>`, `<meta name="robots" content="noindex">` before the first
    launch, and no book title, description or OG/Twitter tags. Every
    `_site` child's `meta` starts with a shared `holdingMeta(matches)`
    helper, which reads the layout's decision and returns the holding head
    when the decision isn't `full` (or the child's data is
    `{ gated: true }`). Otherwise quickstart §3's `noindex` check would
    disappear on `/`.
  - `admin.tsx` layout middleware (the authenticated panel):
    store-health → `requireAdmin` → CSRF origin check on non-GET →
    `noStore` (`private, no-store` on the response). Each admin child
    loader and action **also** obtains the admin through
    `getAdmin(context)`, which throws when the middleware didn't populate
    it. That is defense in depth, and it makes the guard explicit in every
    route task. `requireAdmin` without a valid, fully set-up session:
    - **GET requests, document and `.data` alike**, throw
      `redirect('/admin/sign-in')` (or `/admin/change-password` while
      `must_change_password`). Single fetch carries a thrown redirect
      correctly and reveals nothing (SC-005). A 401 here would show the
      `ErrorBoundary` ("401") on an admin's open tab whenever FR-018c ends
      a session on purpose (a password set by another admin, removal,
      the 30-day lifetime), instead of taking them to sign-in.
    - **Actions** get a 401 that never redirects, so unsaved input
      survives: admin edit forms submit through `useFetcher`, and a 401
      response shows inline "Your session has ended. Sign in again in a
      new tab, then resubmit." while the form keeps its field values.
      T046 verifies against the pinned React Router whether a
      `data({ sessionEnded: true }, { status: 401 })` returned from
      middleware reaches `fetcher.data`. If it doesn't, admin forms save
      their unsent values to `sessionStorage` on submit and restore them
      after re-authentication. Either way the T056 E2E case is the same.
      A no-JS document POST gets a short 401 page with a sign-in link.
  - **The CSRF origin refusal is a page, not a bare 403.** An `Origin`
    that doesn't match `PUBLIC_ORIGIN` (e.g. an owner signing in through
    `www.example.com`, or `127.0.0.1:3000` locally) gets a 403 page that
    says "Please sign in at `<PUBLIC_ORIGIN>/admin`". The origin is public,
    so this reveals nothing. T062 tells operators to 301 every
    non-canonical host to `PUBLIC_ORIGIN` at the proxy.
  - Routes that must **not** sit under the authenticated layout opt out
    with the flat-routes trailing-underscore convention:
    `admin_.sign-in.tsx`, `admin_.change-password.tsx` and
    `admin_.sign-out.ts` (URLs `/admin/sign-in` and so on). Nested under
    `admin.tsx`, the guard would redirect an anonymous `GET
    /admin/sign-in` to itself forever, and a `must_change_password`
    session to `/admin/change-password` forever. Each declares its own
    middleware, and each includes the same shared `noStore` middleware
    that `admin.tsx` uses. `/admin/change-password` is rendered for a
    signed-in session (without `no-store`, Back could restore it from the
    back/forward cache after sign-out), and the sign-in POST response
    carries the new session's `Set-Cookie`, which a misconfigured shared
    cache must never store:
    - sign-in: store-health + `noStore` + origin check;
    - change-password: store-health + `noStore` +
      `requireSessionAllowingPasswordChange` + origin check;
    - sign-out: store-health + `noStore` + origin check.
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
