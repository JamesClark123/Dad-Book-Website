# Data Model: Author Website — Initial Implementation

**Feature**: `specs/jamesloganclark/jam-6-feature-initial-implementation/spec.md`
**Storage**: PostgreSQL 17 (research R3), schema owned by
`src/repositories/main-postgres` (Drizzle, research R4).

Conventions: `timestamptz` everywhere; singleton tables carry
`id integer primary key check (id = 1)`; emails are normalized to lower case
before storage and comparison. "Whitespace-empty counts as not set"
(FR-011d) applies to every text field below; for rich text it is computed
from the document's concatenated text content.

## Entities

### book (singleton — FR-012a)

Exactly one row, edited in place. Details and retailer links live on the
same row so one `UPDATE` publishes them together (FR-012a).

| Field | Type | Constraints |
|---|---|---|
| id | int PK | `= 1` |
| title | text | required to launch (FR-011d); not clearable while live |
| subtitle | text nullable | optional (FR-011e) |
| blurb | text | plain text; required to launch (FR-011d) |
| cover_photo_id | uuid FK → photo nullable | required to launch (FR-011d); referenced photo must be `ready` with alt text (FR-016d) |
| retailer_links | jsonb | array of `{ name, url }`; **one field** for last-save-wins (FR-013b); each `name` non-empty, each `url` absolute `https://` (FR-017a, FR-017); ≥ 1 entry required to launch and while live (FR-011d); no duplicate `url` |
| updated_at | timestamptz | |

### author_profile (singleton)

| Field | Type | Constraints |
|---|---|---|
| id | int PK | `= 1` |
| name | text | required to launch (FR-011d); shown in the header (FR-006) |
| short_bio | jsonb | rich text (research R10): one paragraph, bold/italic, links, line breaks; links per FR-017a; required to launch (FR-011d) |
| full_bio | jsonb | rich text: paragraphs, headings, bold/italic, lists, line breaks, links per FR-017a; required to launch (FR-011d) |
| headshot_photo_id | uuid FK → photo nullable | required to launch (FR-011d); `ready` + alt text (FR-016d) |
| about_photos | jsonb | array of `{ photoId, caption? }`; **one field** (FR-013b); each referenced photo `ready` + alt text (FR-016d), at most once in the list; optional (FR-011e) |
| updated_at | timestamptz | |

### site_settings (singleton)

| Field | Type | Constraints |
|---|---|---|
| id | int PK | `= 1` |
| logo_photo_id | uuid FK → photo nullable | optional (FR-011e); `ready` + alt text when set (FR-016d) |
| copyright_line | text nullable | optional; `© <year> <author name>` is rendered when unset |
| contact_email | text nullable | valid email when set (FR-017b), stored lower-cased, with no `?`, `&`, `,`, `;` or `#` (it becomes a parameterless `mailto:` link, like bio links per FR-017a); omitted from footer when unset (FR-009) |
| social_links | jsonb | array of `{ platform, url }`; **one field** (FR-013b); `platform` ∈ {facebook, instagram, x, tiktok, youtube, goodreads} (FR-017c); `url` absolute `https://` (FR-017a); at most one entry per platform |
| newsletter_url | text nullable | absolute `https://` when set (FR-017a, FR-009a) |
| home_title / about_title | text nullable | FR-011b fallbacks apply when unset |
| home_share_description / about_share_description | text nullable | FR-011b fallbacks |
| home_share_photo_id / about_share_photo_id | uuid FK → photo nullable | FR-011b fallbacks; share images need no alt text (FR-016d) |
| site_icon_photo_id | uuid FK → photo nullable | only a photo whose upload was ICO or another allowed image type; ICO photos are usable **only** here (FR-016c) |
| launched | boolean default false | may only become true when the FR-011d launch gate passes; turning it off after `launched_once` requires the typed confirmation phrase, verified server-side (research R14; FR-011c) |
| launched_once | boolean default false | set true the first time `launched` becomes true; never reset; selects "coming soon"+noindex vs 503 holding behavior (FR-011c) |
| updated_at | timestamptz | |

### photo

| Field | Type | Constraints |
|---|---|---|
| id | uuid PK | |
| status | enum | `processing` \| `ready` \| `failed_upload` \| `remove_failed`. `processing` → (`ready` \| `failed_upload`); stale `processing` → `failed_upload` (sweep); `ready`/`failed_upload`/`remove_failed` → deleted (one transaction) or, when that transaction fails, → `remove_failed` (recorded by a separate transaction). No persisted `removing` state (research R15). See transitions below |
| alt_text | text nullable | required (non-whitespace) before the photo is selectable for page uses: cover, headshot, About photo, logo (FR-016d); cannot be cleared while the photo is in such a use (FR-016d) |
| original_content_type | text | one of image/jpeg, image/png, image/webp, image/avif, image/heic, image/heif, image/x-icon — enforced by magic-byte sniffing, not the client's claim (FR-016c) |
| original_size_bytes | int | ≤ 20 MB (FR-016b) |
| width / height | int nullable | the image's dimensions **after** orientation is applied (research R8), written with the `ready` flip; NULL for ICO uploads (which are usable only as the site icon). Header-declared size must be ≤ 64 MP for HEIC/HEIF (a grid's output size, which must equal the primary `ispe`; a single, non-grid HEVC image's coded size must be ≤ 35,651,584, HEVC level 6.2's maximum picture; grid tiles ≤ 4096×4096 each and consistent with the output; every decoded HEVC item's conformance-cropped size equal to its `ispe`. Padded tile area isn't capped, so ~63 MP panoramas fit) and ≤ 210 MP otherwise, or the upload is refused by pre-flight, before any row is inserted (research R8). `width < 320` photos are accepted but selectable **only** as the logo or site icon; cover, headshot, About photos, and share images require `width ≥ 320`, re-checked inside the save transaction |
| error | text nullable | why `failed_upload` / `remove_failed` (FR-016) |
| created_at / updated_at | timestamptz | |

### photo_version

Every stored version of a photo, the private original included, is a row
here (its bytes in `photo_blob`, below); deleting the photo deletes all its
rows in one transaction via the cascade (FR-016).

| Field | Type | Constraints |
|---|---|---|
| photo_id | uuid FK → photo on delete cascade | |
| variant | enum | `original` \| `w320` \| `w640` \| `w960` \| `w1440` \| `w2048` \| `jpeg1440` \| `share` \| `icon`; PK (photo_id, variant). Variant names are **slots**; `width` records what was emitted: `w320` is emitted at min(source width, 320) and always exists for raster photos, `jpeg1440` at min(source width, 1440), the larger rungs only when ≤ the source width, and `share` (1200×630, letterboxed, never cropped) only for photos ≥ 320 px wide. `icon` exists for every ICO upload (every frame decoded and re-encoded as a fresh PNG frame, never the upload's bytes) and is generated for a raster photo when it is selected as the site icon (center-cropped 64×64 PNG), so whatever the admin picks serves at `/favicon.ico` (research R8) |
| content_type | text | |
| width / height | int | as emitted |
| content_hash | text | hex digest; appears in the public URL so caching is content-addressed (research R9) |
| is_public | boolean | `original` is **never** public (FR-011a, FR-016e); others public only while the photo itself is publicly visible, checked per request (FR-014a) |

`photo_version` holds **metadata only**; the bytes live in `photo_blob`, so
no metadata query (photo library, usage lookups, the staleness sweep, the
per-request visibility check on `/images/*`) can load megabytes by
accident — Drizzle's default `select()` and relational `with:` pull every
column of the tables they touch.

### photo_blob

| Field | Type | Constraints |
|---|---|---|
| photo_id / variant | PK, FK (photo_id, variant) → photo_version on delete cascade | one blob per version row |
| bytes | bytea | metadata already stripped, orientation applied, and colour converted to sRGB for every variant except `original` (FR-016e; research R8); for ICO, every frame was decoded and re-encoded (ancillary PNG chunks such as `eXIf`/`tEXt` dropped, BMP frames rebuilt from pixels) — no public variant is ever a byte copy of any part of the original |

Only one repository function reads this table:
`readVariantBytes(photoId, variant, contentHash)` (the content hash must
match the version row, so a stale URL can't read a replaced variant).
`@tms/main-postgres` uses explicit column projection for every other
photo query and never exposes the table to callers.

**Photo state transitions (FR-016)**

- A row is inserted with `processing` and committed only **after** the
  upload passes pre-flight (research R8 steps 1–5: type, header
  dimensions, colour, ICO structure, a reserved queue slot) and **before**
  the decode/encode runs. A pre-flight refusal inserts nothing, so a
  refused upload never leaves a row to time out and remove by hand. No
  bytes are stored with the row, so no stored version can exist without a
  listed photo. The upload response returns once the row is committed;
  the job's result is stored when it finishes.
- `processing → ready`: one transaction inserts every version row and blob
  (original included) and flips the status with
  `UPDATE photo SET status = 'ready', width = …, height = … WHERE id = $1
  AND status = 'processing'`. If that updates zero rows (the staleness
  sweep already marked a slow upload `failed_upload`), the transaction
  rolls back — no bytes are stored and the sweep's verdict stands; the
  admin sees the upload as failed. All standard variants stored, metadata
  stripped, orientation applied, colour converted to sRGB (FR-016e). The
  lazy raster `icon`
  variant (research R8) is not part of `ready`: the site-icon save encodes
  the 64×64 PNG **before** opening its transaction, then the transaction
  re-verifies `status = ready`, inserts the variant row and its blob, and updates
  `site_icon_photo_id` together (no image encode ever runs while DB locks
  are held). If generation fails, the save fails — `site_icon_photo_id`
  never references a photo without an `icon` variant, and the photo simply
  stays `ready` without one.
- `processing → failed_upload`: processing failed (a decode error, the
  image worker process killed for running out of memory, the 180 s job
  timeout, a crash, or a server shutdown that interrupted the job;
  `error` records which) or was abandoned. Like the `ready` flip, the
  write is conditional (`UPDATE … WHERE id = $1 AND status =
  'processing'`), so a late failure never overwrites what the sweep or an
  admin did to the row first. Because
  bytes are written only with the `ready` flip, a failed or abandoned
  upload has stored nothing; the row stays listed as failed (not
  selectable) until the admin removes it (FR-016). A crash or restart
  mid-upload leaves the row `processing`, so an opportunistic sweep (run on
  photo-library reads) marks any `processing` row older than 15 minutes as
  `failed_upload` (`UPDATE … WHERE status = 'processing' AND created_at <
  now() - interval '15 minutes' AND id <> ALL($live)`) — abandoned uploads
  always become removable, never stuck "still processing". `$live` is the
  image pool's `activeIds()`: with one job at a time, 4 waiting and a
  180 s job timeout, a legitimate job can finish close to 15 minutes after
  its row was created, so the sweep skips every photo the pool still holds
  (exact, since one server process owns the pool; research R8). The live
  ids are a **required** argument (no default), and an empty pool is
  passed as `'{}'`, never `NULL`: `id <> ALL(NULL)` is NULL and would
  sweep nothing. The library's `pollWhileProcessing` takes the same live
  ids, so a live row past 15 minutes keeps the library polling.
- **Removal** (`ready`, `failed_upload`, or `remove_failed` → deleted) is
  **one transaction**: lock the photo `FOR UPDATE`, run the in-use check
  for **every** status (one query; `failed_upload`/`remove_failed` aren't
  selectable, but checking regardless makes a retry safe by construction;
  FR-016a), then `DELETE FROM photo`, which
  cascades to every `photo_version` and `photo_blob` row (FR-016). There is
  no persisted `removing` state: uncommitted, it would be visible to no
  one; committed before the delete, a crash in between would strand the
  photo with no sweep to rescue it (research R15).
- **Removal failure → `remove_failed`**: the delete transaction rolled back,
  so every version still exists. A **separate** transaction then locks
  the photo `FOR UPDATE`, re-runs the in-use check, and sets
  `status = 'remove_failed'` and `error` conditionally (`UPDATE … WHERE
  id = $1 AND status = $prior`), so the photo stays listed, marked, and
  unselectable, and the only action is retrying the same removal
  transaction (FR-016). If another admin's save started using the photo
  between the two transactions, the marking re-check finds it in use and
  leaves the photo at its prior status, and the admin sees the usage-list
  refusal. Without that re-check, the photo would be in use yet
  unselectable, and a retry could delete it from under an `about_photos`
  list, which has no FK. If even that marking transaction fails, the photo
  keeps its prior status with all its bytes intact and the admin sees the
  error — it can never be left half-removed or stuck.
- Photos are selectable for a use only when `status = ready`, with alt
  text for page uses (FR-016d). Whether a photo is ICO is **derived** from
  `original_content_type = 'image/x-icon'` (no separate flag to drift);
  ICO photos are selectable only as the site icon (FR-016c).

**In-use check (FR-016a)**: a photo is in use iff referenced by
`book.cover_photo_id`, `author_profile.headshot_photo_id`,
`author_profile.about_photos[].photoId`, or `site_settings`'
`logo/home_share/about_share/site_icon` photo ids. The refusal message
names each referencing use. The scalar photo columns are FKs
(`ON DELETE RESTRICT`); `author_profile.about_photos` is jsonb with **no
FK**, so the locking protocol is what protects it: saves that reference
photos lock each referenced row `FOR SHARE` and re-check, inside the
transaction, that every row came back (zero rows = removed concurrently →
save refused naming the photo) and is `ready` with the use's requirements
(alt text, width); removals lock the photo `FOR UPDATE` before the in-use
check, which therefore sees any save that committed first (research R15).
The FR-019a race cannot leave a page pointing at a missing photo.

### admin_account

| Field | Type | Constraints |
|---|---|---|
| id | uuid PK | |
| email | text unique (lower-cased) | valid email |
| password_hash | text | Argon2id (research R6) |
| password_self_set | boolean | true only when the owner set the current password themselves; only such accounts count toward the last-admin rule (FR-019) |
| must_change_password | boolean | true when the password was seeded, set by another admin, set by recovery, or added in storage (FR-018d); while true, every interface except the change-password step is refused |
| temp_password_set_at | timestamptz nullable | set when another admin, the recovery action, or a developer in storage sets the password; that password stops working 72 h later unless replaced (FR-018d); signing in does not extend it. **NULL for the seeded password**, which FR-018d deliberately leaves out of the expiring list (it must still be replaced at first sign-in via `must_change_password`; research R13). Cleared when the owner sets their own password |
| created_at / updated_at | timestamptz | |

**Invariant (FR-019, FR-019a)**: no **admin-panel** remove or set-password
transaction may commit that leaves zero accounts with
`password_self_set = true`; those actions lock the account rows
(`FOR UPDATE`) and recount before commit. The invariant scopes to the
in-product actions FR-019 names — the deployment-level seed and recover
one-shots (contracts/ops-cli.md) are the sanctioned paths that legitimately
commit with zero self-set accounts (a freshly seeded site, or recovery of
the sole admin), and are not subject to it.

### session

| Field | Type | Constraints |
|---|---|---|
| id | uuid PK | |
| token_hash | text unique | SHA-256 of the opaque cookie token; raw token never stored |
| admin_account_id | uuid FK → admin_account on delete cascade | indexed (`session_admin_account_id_idx`, migration 0001) for "end this admin's sessions" |
| created_at / last_seen_at | timestamptz | `last_seen_at` is informational: refreshed at most once a minute |
| expires_at | timestamptz | 30-day absolute lifetime (assumption; spec is silent); set and checked on the database's clock (`now()`); indexed (`session_expires_at_idx`) for the prune |

Removing an account or setting its password deletes its sessions in the
same transaction (FR-018c). The FK cascade backstops **removal only** — a
password change deletes no rows via FK, so the explicit same-transaction
delete is the sole enforcement there and must never be refactored away.
Validating a session is a single indexed read (no per-request writes
beyond the throttled `last_seen_at`); expired rows are pruned when a new
session is created (sign-in), not on every request. The owner's own
password change is a compare-and-swap on the verified `password_hash` and
the submitting session's row, so a concurrent reset by another admin wins.

### email_throttle (per-account delay, FR-021, FR-020)

Keyed by the **submitted** (normalized) email, whether or not an account
exists, so delay behavior and messages cannot reveal account existence
(FR-020). A dummy Argon2 verification runs for unknown emails to equalize
timing.

| Field | Type | Constraints |
|---|---|---|
| email | text PK | normalized |
| consecutive_failures | int | a successful sign-in past the delay **deletes the row** (matching research R7), clearing the count and any residual `not_before` from the successful attempt's own claim, so e.g. a second device signs in immediately after |
| not_before | timestamptz | next allowed password check: delay 1, 2, 4, 8 s doubling, capped at **10 s** (FR-021); attempts before it are refused immediately without a password check. The slot is **claimed atomically** (single upsert advancing `not_before`) before Argon2 runs, so concurrent attempts across servers get one check per window (FR-019a; research R7/R15) |
| updated_at | timestamptz | rows older than a day are pruned opportunistically on failures and successes, at most once a minute per server; indexed (`email_throttle_updated_at_idx`) |

### source_throttle (per-source blocking, FR-021)

| Field | Type | Constraints |
|---|---|---|
| bucket | text PK | `ip4:<addr>`, `ip6-64:<prefix>`, `ip6-56:<prefix>`, `ip6-48:<prefix>`; derived by the server from the socket address or the `TRUST_PROXY`-th `X-Forwarded-For` entry from the right, never from client-settable input (FR-021; research R7). The address is normalized first: port/brackets stripped, IPv4-mapped/compatible IPv6 (`::ffff:a.b.c.d`, `::ffff:0:a.b.c.d`) collapsed to `ip4:a.b.c.d` — otherwise a server listening on `::` would put every IPv4 client in one /64 bucket — and IPv6 expanded before prefixing |
| window_start | timestamptz | fixed 1-hour window; indexed (`source_throttle_window_start_idx`) for the prune of windows idle 2 h (at most once a minute per server) |
| count | int | every attempt increments all of the source's buckets **before** any other work, in one atomic upsert that also returns whether the bucket is over its cap (so a concurrent burst is capped as it arrives); a success, or the expired-temporary-password outcome, decrements it again (never below 0) — failed and refused attempts stay counted |
| blocked_until | timestamptz nullable | set when `count` exceeds the bucket's cap |

Hourly caps (FR-021): IPv4 address and IPv6 /64 → **100**; /56 → **150**;
/48 → **250**. Manual retrying (one attempt / 5 s for 3 min ≈ 36) stays
under half the /64 cap, as FR-021 requires. Counts persist across restarts
(they are rows); recovery is time-based only — never deployment-level.

## Derived/validation rules shared across entities

- **Launch gate (FR-011d)**: `launched` may be set true only when
  `book.title`, `book.cover_photo_id`, `book.blurb`,
  `retailer_links ≥ 1`, `author_profile.name`, `headshot_photo_id`,
  `short_bio`, `full_bio` are all set (non-whitespace). While `launched`,
  a save that would clear any of them, or remove the last retailer link,
  is refused with a message naming the field.
- **Link validation (FR-017a)**: retailer, social, newsletter → absolute
  `https://` URLs only. Rich-text (bio) links → `https://` absolute, or
  `mailto:` with exactly one valid address and no query parameters, or a
  same-site path (`/`, `/about`, `/#buy` only); `//…` and `/\…` refused;
  `http://` refused with a message suggesting `https://`.
- **Per-field saves (FR-013b)**: admin actions update only the fields whose
  submitted value differs from the value the form loaded — each form
  carries an `orig_<field>` hash of what it loaded and the server diffs
  (`changedFields()`, research R15), so the rule holds without JavaScript
  and for stale tabs; `retailer_links`, `social_links`, and `about_photos`
  are single jsonb columns, so each list is one field. Both the loaded and
  the submitted value pass through the same per-kind normalizer before
  hashing (text trimmed with `""` → null, lists in a fixed key order with
  empty rows dropped, rich text re-serialized through its schema), and
  rich text is stored in that normalized form, so an untouched field
  always hashes the same as what was loaded. Across `useFetcher` saves the
  form keeps each `orig_<field>` paired with the value its input shows: a
  snapshot taken at mount, updated only from the action's `savedHashes`
  for the fields it wrote, never from revalidated loader data (research
  R15).
