# HTTP Contract: `@tms/web`

The single deployable's entire HTTP surface (research R2). Anything not
listed is a 404. FR-014/SC-005: every route below marked **admin** refuses
unauthenticated requests with a redirect to `/admin/sign-in` for every
GET (document and `.data` alike) and a 401 for actions (research R17).
Except `change-password` and `sign-out`, those routes also refuse sessions
whose account has `must_change_password = true` (FR-018d; sign-out stays
available so a temporary-password holder on a shared machine can end
their session) — GETs from such a session redirect to
`/admin/change-password`, actions get 403. Admin-session responses, and every response from the three
`admin_.*` routes, always carry `Cache-Control: private, no-store`
(FR-011c).

## Global behavior (pathless layout route over the public pages)

Gating is **route middleware** (React Router ≥ 7.9,
`future.v8_middleware`; research R17), which runs for every request a
route matches — document, single-fetch `.data` (including
`?_routes=`-filtered requests that run a single loader), action, and
resource-route requests — unlike a layout loader, whose siblings run in
parallel and whose children's `.data` requests skip it. The shared
store-health guard (`src/server/store-health.ts`) and launch/session gate
(`src/server/gate.ts`) are middleware on the `_site.tsx` pathless layout
over the public pages, on the `admin.tsx` layout over the authenticated
admin panel, and on each route outside those layouts (`admin_.sign-in`,
`admin_.change-password`, `admin_.sign-out`, and the image/favicon resource
routes) — FR-018f forbids serving the admin panel, not just the public
pages, from an unreadable or empty store. Public content is readable only
with a `FullViewGrant` the gate issues for the `full` decision, so a
gated request returns no content from **any** loader, and the hydration
payload of a holding page carries nothing the holding page doesn't show
(FR-014a/FR-011c). That includes the `_site.tsx` layout's **own** loader,
which feeds the header/footer chrome: for `holding`/`unavailable` it
returns exactly `{ decision, authorName }` from a narrow holding-view
reader, and only for `full` does it read the chrome (logo, nav, contact
email, social links, newsletter URL, whether retailer links exist)
through grant-taking readers. On a gated request each `_site` child's
`meta` emits the holding head itself (holding `<title>`, `noindex` before
the first launch, no book title or OG/Twitter tags), because the leaf
route's `meta` replaces its ancestors' (research R17). `root.tsx` stays
document shell + providers only
(`react-routing.md` §4). The holding and temporary-error surfaces are
ordinary pages (`src/pages/holding/`).

| Condition | Visitor (no admin session) | Signed-in admin |
|---|---|---|
| Store unreadable or zero admin accounts (FR-018f) | 503 temporary-error page, `no-store`; reason + store identity logged | same 503 (a request with the uploader's `X-Requested-With: tms-uploader` header gets it as JSON, `{ ok: false, code: "unavailable" }`, see `/admin/photos/upload`) |
| `launched = false`, `launched_once = false` | 200 holding page: author name if set + "coming soon", `<meta name="robots" content="noindex">` + `X-Robots-Tag: noindex`, `no-cache` (FR-011c) | full pages, placeholders for missing content |
| `launched = false`, `launched_once = true` | **503** holding page: "temporarily unavailable" + `Retry-After`, **no** noindex/removal signal (FR-011c) | full pages |
| `launched = true` | full public pages | full pages + admin chrome |

"Signed-in admin" throughout this table means a session whose account has
**completed** any forced password change. A `must_change_password` session
is treated as a visitor on public routes and reaches only
`/admin/change-password` and `/admin/sign-out` (FR-018d: no access except
that step, through any interface).

## Public routes

| Route | Method | Behavior |
|---|---|---|
| `/` | GET | Home: hero (cover, title, subtitle, blurb, buy buttons — only configured retailers, FR-002; no buy area and no "Buy the Book" nav when zero retailers, FR-002a), author section (headshot, short bio, "Read more", FR-003). `#buy` anchors the hero; navigating to it makes the buttons fully visible and moves focus to them (FR-008). Server-rendered `<title>`, meta description, OpenGraph/Twitter share tags with FR-011b fallbacks. LCP markup: the hero cover is an eager `<img fetchpriority="high">` with `srcset`/`sizes` over the WebP rungs, explicit `width`/`height`, and a `<link rel="preload" as="image" imagesrcset imagesizes>` in the SSR head (SC-007). Anonymous: `Cache-Control: no-cache` (revalidated on every load, SC-003, yet back/forward-cache eligible); admin-rendered: `private, no-store` |
| `/about` | GET | About: full biography rendered server-side from rich-text JSON (allowlist renderer), About photos alongside (FR-004, FR-005); FR-011b meta with fallbacks; same `Cache-Control` rule as `/` |
| `/images/:photoId/:variant-:hash.:ext` | GET | Public photo variant (never `original`, FR-011a). Served **only** while the photo is publicly visible now: site launched (or the variant is the site icon, which the holding page may use) and the photo referenced by public content (FR-014a); store-health middleware applies. Hit: bytes with `Cache-Control: private, max-age=31536000, immutable` — **`private`** so no shared cache (ISP/corporate proxy, or a CDN switched on later) can keep a copy nothing can purge; visitors' browsers are the only external copies (research R9). Refusal/miss: 404 with `no-store` (refusals never cached beyond the window, FR-014a) |
| `/favicon.ico` | GET | Site icon when configured (served like a public variant, same `Cache-Control`), else the bundled default, which the route imports — never a file in `public/`, where `express.static` would answer first and pin it in browsers (research R17) |
| `/robots.txt` | GET | **Always allows crawling.** Keeping pages out of the index pre-first-launch is done by the holding page's `noindex` meta (and `X-Robots-Tag` header) — a robots.txt disallow would stop crawlers from ever fetching the page, so they could never see the `noindex` and might index the bare URL from external links. Post-launch switch-off likewise stays crawlable so the 503 + `Retry-After` is visible and rankings are preserved (FR-011c). Nothing admin-specific revealed |
| `/healthz` | GET | 200 iff the server is up, the DB is reachable, **and** migrations are applied (any of those broken → non-200). The zero-admins state is still 200 — serving the FR-018f 503 pages *is* the intended behavior there — so a fresh `docker compose up` (whose migrate one-shot has run) becomes healthy before seeding (Rule VII bootability). The body is a bare `ok`: the degraded reason and store identity go to the server logs (FR-018f), never to this public, unauthenticated response — an anonymous caller must not learn the site has zero admin accounts |

Public requests to anything under `/admin` except sign-in redirect to
`/admin/sign-in` (every GET, document or `.data`, so a client-side
navigation after a session ends lands on sign-in rather than an error
screen) or get 401 (actions), revealing nothing (SC-005). An admin form
that gets the 401 shows "Your session has ended. Sign in again in a new
tab, then resubmit." inline and keeps its field values (research R17).
The refusal's body depends on who asked: React Router's single-fetch
`fetch()` gets JSON `{ "sessionEnded": true }`, which the route's
`clientAction` (`withSessionEnded`, `src/utils/session-ended.ts`) turns
into action data with status 401 — without it the client would throw the
non-encoded 4xx to the error boundary — while a native document POST
(`Sec-Fetch-Dest: document`, or `Accept: text/html` without Sec-Fetch
headers; i.e. a form submitted before hydration) gets a short HTML page
saying the session ended, with a sign-in link, instead of raw JSON. The
403 for a `must_change_password` session follows the same split, its page
linking to `/admin/change-password`.

## Request limits (all routes; research R17)

Enforced by the server entry (`src/server/main.ts`) **before** React Router
sees the request, because `request.formData()` would otherwise buffer an
unbounded body in the one container that also serves the public site:

- Upload: body ≤ **21 MB** (FR-016b's 20 MB file plus multipart
  overhead) for a `POST` whose **normalized** path is
  `/admin/photos/upload`: lower-cased, percent-decoded, query dropped, one
  trailing `.data` and any trailing slashes stripped. The library's
  uploader posts to `/admin/photos/upload` itself (`fetch()`, research
  R8), but React Router also matches `/admin/photos/upload.data` and
  `/admin/photos/upload/`, so those get the same allowance. Every other request: body ≤
  **256 KB**; anything the normalization misses gets the smaller cap,
  including a path whose percent-escapes don't decode (the normalizer
  catches the `URIError` instead of answering 500).
- A declared `Content-Length` over the cap → **413** immediately, before
  the body reaches any handler; the server then reads and discards the
  rest of the body (up to 32 MB / 30 s) so the connection closes cleanly
  and the browser can render the 413 instead of reporting a reset; past
  that budget the connection is dropped. Chunked bodies are counted as
  they stream and aborted with 413 the moment the cap is crossed.
- Session and CSRF checks run in route middleware **before** any action
  reads the body; an unauthenticated or cross-origin upload is refused
  without parsing a byte of it.
- The upload action parses with a streaming multipart parser
  (`@remix-run/multipart-parser`'s streaming `parseMultipartRequest`, pinned
  to an exact version because it ships on the package's `/future` entry):
  the file part is piped chunk by chunk to the per-upload temp file, never
  held in memory; `maxFileSize` 20 MB, one file (in the `photo` field), at
  most 8 parts, 16 KB per non-file field, 8 KB per part header, and a total
  of 20 MB + 64 KB. Every parser limit or malformed body is a fixed
  refusal: an over-size file is `too-large`, anything else `invalid` —
  never a 500.
- At most **2 upload bodies are received at once** (an in-flight gate taken
  before the body is read and released once it is on disk or refused). A
  POST over that, or one that arrives while the image queue has no free
  slot, is refused `busy` (503 + `Retry-After: 5`) before a byte of the
  body is read.
- **FR-016b's message for files over the limit.** A 413 sent mid-upload
  usually reaches the page as a connection reset, so the upload UI checks
  `file.size` against `MAX_UPLOAD_BYTES` (from `@tms/images/limits`)
  before sending and shows the 20 MB message, and maps a 413 or a network
  failure on the upload request to the same message. Without JavaScript,
  the file input shows "Maximum 20 MB", and the server's 413 for the
  upload path is a small HTML page stating the limit with a link back to
  `/admin/photos`; other paths get a plain-text 413.
- The file part is written to a fixed name (`input`) inside a fresh
  `mkdtemp` directory (mode 0700); the client's filename is never part of
  a path. The action owns that directory until it hands the job to the
  image pool, so a parse failure, a 413 abort or a client disconnect
  leaves nothing on disk.
- The TLS-terminating proxy in front of a deployment must allow ≥ 21 MB
  request bodies (nginx defaults to `client_max_body_size 1m`; T062
  deployment notes).

## Admin panel routes (`/admin/**`)

All server-rendered React Router routes; mutations are route **actions**
(POST with form data or JSON). Route files: the authenticated panel nests
under the `admin.tsx` layout (`admin._index.tsx` is the dashboard;
`admin.book.tsx`, `admin.photos.$id.$file.ts`, …), whose middleware runs
store-health → `requireAdmin` → origin check → `private, no-store` for
every page, `.data`, action, and resource request beneath it (`noStore`
being the shared middleware that sets `private, no-store`), and whose
children each also call `getAdmin(context)` in their own loader/action.
`/admin/sign-in`, `/admin/change-password`, and `/admin/sign-out` are
`admin_.sign-in.tsx`, `admin_.change-password.tsx`, and
`admin_.sign-out.ts` — the trailing underscore opts them **out** of the
`admin.tsx` layout, whose guard would otherwise redirect an anonymous
sign-in (or a forced password change) to itself forever — and each
declares its own middleware, each including the same `noStore` (research
R17): change-password is rendered for a signed-in session, and the sign-in
response carries the new session's `Set-Cookie`.

CSRF is covered by SameSite=Lax cookies plus an `Origin`-header check on
**every** mutation — every admin action, and sign-in and sign-out too
(login CSRF) — against the configured `PUBLIC_ORIGIN` env value (never the
proxy-supplied `Host` header, which a misconfigured proxy makes
attacker-influencable). The server also presents every request to React
Router at `PUBLIC_ORIGIN` (host and scheme), so React Router's own action
origin check agrees with this one behind a proxy that doesn't forward
`Host` or terminates TLS. A mutation whose `Origin` header is **absent** is
refused (403) like a mismatched one: every supported browser sends
`Origin` on POST. The refusal is a short page, not a bare 403: "Please
sign in at `<PUBLIC_ORIGIN>/admin`" (the origin is public, so it reveals
nothing). Deployments 301 every non-canonical host (e.g. `www.`) to
`PUBLIC_ORIGIN` at the proxy (T062).

Every edit form is a server-rendered `<form method="post">` that works
before hydration and without JavaScript: inputs are named `field_<name>`
(list cells `field_<name>.<index>.<key>` under an empty `field_<name>`
marker; bios as JSON in a hidden `field_<name>`), and the JavaScript save
posts the same fields to the same action. A field absent from a
submission is skipped, never cleared. A refused submission returns the
readable submitted values (`submitted`) so a native post re-renders them.

Every edit form carries an `orig_<field>` hidden input per field — the
SHA-256 of the canonical JSON of the value it rendered — and the action
writes only the fields whose submitted value hashes differently, so
per-field saves (FR-013b) hold for a full-form post made before hydration
or from a stale tab (research R15). Both sides hash the **same normalized
representation**: the loader normalizes the DB value and the action
normalizes the parsed submission with one per-kind normalizer in
`@tms/domain` (text trimmed with `""` → null; lists parsed to a fixed key
order with empty rows dropped; rich text re-serialized through the bio
schema; photo ids). Otherwise an untouched NULL field, list, or TipTap
bio would hash differently and be written on every save.

After a `useFetcher` save the form stays mounted and its inputs keep what
the admin sees, so the hidden `orig_<field>` inputs are rendered from a
per-form **snapshot** of values and hashes taken at mount, never from
revalidated loader data. The action's response carries `savedHashes` (the
hash of each field it wrote), and the form replaces only those entries.
Every `orig_<field>` therefore stays the hash of what its input was
initialized with, and a second save from the same tab can't overwrite
another admin's newer value (research R15).

| Route | Methods | Behavior |
|---|---|---|
| `/admin/sign-in` | GET, POST | POST: normalize email → per-source + per-email throttle checks (FR-021, order: source count → free verify slot → email delay → verify). The source step is one atomic increment-and-check per bucket, so every attempt is counted before anything else runs and a concurrent burst from one source is capped as it arrives (attempt 101 in a window is refused); a success, and the expired-temporary-password outcome, give the attempt back. At most two Argon2 verifications run at once per server; an attempt that finds both busy is refused at once with the generic message, before its email slot is claimed (never queued, FR-021) → Argon2 verify (dummy verify for unknown emails, FR-020; the dummy hash is made at startup with the same Argon2id parameters as every real hash) → create session, set HttpOnly SameSite=Lax cookie (`Secure` per `PUBLIC_ORIGIN` scheme; see Headers). Failures: one generic message; throttle messages identical whether the email exists (FR-020). Temporary password: valid only within 72 h of `temp_password_set_at` (FR-018d; seeded passwords have no `temp_password_set_at` and don't expire). **Expired temporary password**: only after Argon2 verifies the submitted password as correct does the response say "This temporary password has expired. Ask another admin to set a new one, or ask the site operator to run recovery." — it tells nothing to anyone who doesn't already hold the password (FR-020 intact), timing is identical to every other outcome, and it counts as neither a throttle failure nor a success (the email row is neither incremented nor cleared; source counters unchanged). Success with `must_change_password` lands on `/admin/change-password` |
| `/admin/sign-out` | POST | Deletes the session row, clears the cookie |
| `/admin/change-password` | GET, POST | With `/admin/sign-out`, the only route a `must_change_password` session may use (FR-018d). POST: the current password is **always** required (FR-018d, US5 scenario 5) — for a forced change that is the temporary password itself, so a hijacked session cannot set a password without knowing it; the 72 h window applies wherever that temporary password is verified, so a change-password submission after it expires is refused too (mid-flow included), with the same expired-password message, and another admin or the recover CLI is then the path, exactly as the recover output's "replace within 72 h" instructs (seeded passwords don't expire); new password per policy (≥ 12 chars, not on breached list, FR-018d); sets `password_self_set = true`, clears markers, and deletes **all** the account's sessions, issuing the submitting client a fresh session cookie in the same response (rotation) — FR-018c's "end that account's active admin sessions" holds with no carve-out, so a hijacked parallel session dies with the change. The update is a compare-and-swap: it applies only while the submitting session still exists and the stored hash is still the one just verified, so a reset by another admin between verification and commit is never undone — that submission gets the page's own session-ended message instead ("Your session ended, possibly because another admin reset your password. Sign in again, then change your password."), and the typed current password, now stale, is cleared. A current-password attempt inside the per-email delay is refused with its own message ("…wasn't checked because of too many attempts in a short time. Wait a moment and try again."), not "not accepted" (the session already identifies the account); it doesn't claim wrong attempts, since a correct attempt (or a double submit) also starts the delay. The page always offers Sign out (a POST to `/admin/sign-out`), and a voluntary change also links back to `/admin` |
| `/admin` | GET | Dashboard: launch state, content checklists |
| `/admin/book` | GET, POST | Edit book details + retailer links; one save publishes both (FR-012a); per-field update (FR-013b); link/launch-gate validation (FR-017a, FR-011d) |
| `/admin/author` | GET, POST | Name, short bio, full bio (rich-text JSON validated server-side per research R10), headshot, About photos list |
| `/admin/site` | GET, POST | Footer (copyright, contact email FR-017b, social links FR-017c, newsletter FR-009a), page titles/share meta, logo, site icon |
| `/admin/launch` | POST | Turn `launched` on (gate per FR-011d) or off; off after first launch requires `confirm_phrase` to equal `take the site offline` (trimmed, case-insensitive), typed by the admin into the warning dialog and **compared server-side** — missing or wrong → refused with a message, nothing changes (FR-011c; research R14) |
| `/admin/photos` | GET | Photo library: status, alt text, where used; `failed_upload` (with its error) and `remove_failed` marked and unselectable (FR-016); the loader returns `pollWhileProcessing` (a `processing` row younger than 15 minutes by the database's clock, or one the image pool still holds), and the page revalidates every 2 s while the tab is visible and `pollWhileProcessing` is true (without JavaScript it says to refresh). The staleness sweep run here skips photos the image pool still holds (a required live-ids argument, `'{}'` when the pool is empty). Renders the message for `?uploaded=1` or `?uploadError=<code>` (fixed codes only, never free text) after a no-JS upload, then drops both parameters with a `replace` navigation once hydrated. The file input uploads multiple selected files **one at a time** with `fetch()` from a module-level queue store (so an error boundary or a revalidation redirect can't drop it) and sends each only when the freshest `queueSlotsFree` (from the last upload response or its own `GET /admin/photos/upload` slot check) is above 0; on a 503 whose JSON says `code: "busy"` it keeps the remaining files, shows "Waiting for the server…", waits `retryAfterSeconds` (default 5 s) and checks again; only after 5 minutes of visible waiting for one file does it show the busy message. Any result outside the JSON contract (non-JSON body, proxy 5xx, 403, network failure, 401, opaque redirect) pauses the queue with its files listed and a **Resume** button (the file in flight is re-sent only after a 401, 403 or opaque redirect; after a network failure or proxy 5xx it is marked "may already be uploaded" and left out). A JSON `unavailable` 503 also pauses, and Resume re-sends the in-flight file (refused before the body is read). The store records the enqueuing admin's id and sends it as `X-Upload-Account` on every upload and slot check; a JSON `account-changed` answer clears the store with a notice. The store survives in-app navigation and sign-in — the admin chrome's links, its status line's link to the library and the pause banner's "Sign in again" are client-side navigations, and the sign-in form is submitted client-side once hydrated (a plain POST before) — and keeps sending while the library is unmounted; the admin chrome and the sign-in page show how many files are waiting (the sign-in page pauses a store that still has files to send), and sign-out (reading the queue at click time) clears it. Files not yet sent stay listed, each unsent or uploading file has a **Cancel** (an unsent file leaves the queue; the one uploading is aborted and marked "may already be uploaded"), each upload has an overall time limit of 60 s plus the file at 25 KB/s, after which it is stopped, marked "may already be uploaded" and the queue moves on, and unloading the page while any are waiting asks first (`beforeunload`) (research R8). Removing a `ready` or `processing` photo asks for confirmation first ("Remove this photo? … can't be undone"); retrying a failed removal is one click. A failed alt-text save or removal says "your session has ended" only for a 401/403 whose JSON says `sessionEnded`; a 503 says the database is unavailable; anything else says "Couldn't save — try again" |
| `/admin/photos/upload` | POST | Order (research R8): **(1)** store-health, session + origin checked by middleware before the body is read; **(1b)** for a request with the uploader's header, its `X-Upload-Account` compared with the session's admin id, also before the body is read — different **or missing** (fail closed) → 409 `account-changed`, zero `photo` rows; **(2)** streamed multipart ≤ 20 MB (FR-016b; Request limits above), the file part written straight to a per-upload temp file on disk, never held in memory; **(3) pre-flight on the main thread, before any row exists**, by a bounded, iterative header parser (research R8 step 2): magic-byte type allowlist (FR-016c); header-declared dimensions (≤ 64 MP HEIC/HEIF measured on the grid output size, ≤ 35,651,584 pixels (HEVC level 6.2's maximum picture) for a single image's coded size, refused with its own `heic-single` "export it as JPEG" message, 4:4:4 HEVC refused with the colour refusal's "export it as JPEG" message, with the grid, tiles (each ≤ 4096×4096) and conformance-cropped HEVC sizes required to agree with `ispe`; ≤ 210 MP otherwise — refused with a message naming the limit; a raster image whose widest WebP derivative would exceed WebP's 16,383 px side is refused `too-tall`, and HEIC/HEIF fails the same way in the worker); HEIC colour classification (unconvertible colour → the "export as JPEG" refusal); ICO directory and per-frame header checks; a slot reserved in the image worker queue — when it is full (or the server is shutting down), 503 + `Retry-After: 5` and "the server is busy processing photos, try again in a minute". **(1c)** a full image queue, or 2 upload bodies already being received (the in-flight gate), → 503 `busy` + `Retry-After: 5`, also before the body is read; Any refusal in (1c)–(3) leaves **zero** `photo` rows and deletes the temp file; **(4)** insert and commit the `processing` row; **(5)** hand the job (the temp file's path, never its bytes over IPC) to the image worker process and **respond at once** (no waiting on the decode, so no proxy read timeout); the library shows it as processing (FR-016c). **Responses:** only a request with the uploader's `X-Requested-With: tms-uploader` header gets JSON, `{ ok, code, photo?, queueSlotsFree, retryAfterSeconds? }`, on every outcome the action produces, plus two answers from before the action: 409 `{ ok: false, code: "account-changed" }` from step (1b) and, from the store-health guard, 503 `{ ok: false, code: "unavailable" }` (no `queueSlotsFree`). The uploader reads the JSON `code` before the status, so `account-changed` is never treated as a 403 or 401 (the 413 from the body limit is HTML and is handled by status). Every other POST (no JavaScript, before hydration, a browser or proxy that omits Fetch Metadata headers) gets post/redirect/get: `303 /admin/photos?uploaded=1` on success, `303 /admin/photos?uploadError=<code>` on a refusal. The job's result is stored when it finishes: bytes + `ready` in one transaction, or `failed_upload` with the error (a decode failure, out of memory, the 180 s job timeout, or "interrupted by a server restart" on shutdown), each conditional on the row still being `processing` |
| `/admin/photos/upload` | GET | The uploader's free-slot check (research R8): only with `X-Requested-With: tms-uploader` (404 otherwise), with the same store-health and `X-Upload-Account` checks as the POST (409 `account-changed`, or 503 `unavailable`, both without `queueSlotsFree`, so the client's slot parser accepts both shapes), otherwise answering `{ ok, code, queueSlotsFree }` (0 from the moment shutdown starts, so no upload is invited during the drain); an ended session gets the usual redirect, which the uploader's `redirect: 'manual'` fetch sees as opaque and pauses on |
| `/admin/photos/:id` | POST | Update alt text (not clearable while in a page use, FR-016d); remove (refused with usage list when in use — checked for every status, FR-016a; `failed_upload` photos are never selectable, so in practice never in use); retry removal for `remove_failed` (FR-016) |
| `/admin/photos/:id/:variant-:hash.:ext` | GET | **Admin-only image address** for photos visitors can't currently see (FR-014a); under the `admin.tsx` middleware **and** calls `getAdmin(context)` itself (a resource route must never rely on a parent alone); never serves `original`; `Cache-Control: private, no-store` |
| `/admin/accounts` | GET, POST | List admins; add admin (email + password per policy; sets `must_change_password`, `temp_password_set_at`, FR-018d); remove admin (last-admin rule FR-019, locks rows, ends sessions FR-018c); set another admin's password (same markers + rules). Your own row offers no temporary password — it links to `/admin/change-password` — and the action refuses a temporary password for your own account, pointing to Change password. A malformed account id is refused as "That admin no longer exists." |

## Error semantics

- Validation failures return the form with field-level messages; nothing
  partial is saved (FR-017, FR-013a). A refusal that concerns one field
  (an invalid bio, a photo that is gone, unready, or lacks alt text) is
  reported under that field; form-level messages are for form-level
  refusals (launch clear-protection, a save that failed).
- An admin save that fails unexpectedly (a database error) is logged and
  returned as a form-level error with the form still showing the admin's
  edits — never thrown to the error page, which would discard them.
- A save that cannot be stored durably surfaces an error and is not shown
  as saved (FR-013a); there is no client-side optimistic success state.
- 404s and refusals never reveal whether an email or resource exists
  (FR-020, SC-005).

## Headers (all responses)

Strict security headers. `Content-Security-Policy`:

```text
default-src 'self'; script-src 'self' 'nonce-<per-request>';
style-src 'self' 'unsafe-inline'; img-src 'self';
base-uri 'none'; form-action 'self'; frame-ancestors 'none';
object-src 'none'
```

`base-uri`, `form-action`, and `frame-ancestors` do **not** fall back to
`default-src`, so they are stated explicitly; `frame-ancestors 'none'`
covers public pages as well as admin. The nonce is generated per request
in the server entry's `getLoadContext` and must reach **every** inline
script React Router emits: `<ServerRouter nonce>` in `entry.server.tsx`
(the streamed hydration chunks), and `<Scripts nonce>` and
`<ScrollRestoration nonce>` in `root.tsx` (via a nonce context provider) —
missing any one silently breaks hydration in production. No other inline
script is permitted. `style-src 'unsafe-inline'` is because the Radix
primitives under the shadcn components set inline `style` attributes for
portal positioning; inline *styles* without inline scripts are an
accepted, low-risk carve-out. The CSP is set in `entry.server.tsx`, which
React Router calls for **document** requests only.

`X-Content-Type-Options: nosniff`, `Referrer-Policy:
strict-origin-when-cross-origin`, and `X-Frame-Options: DENY` (legacy
browsers; CSP `frame-ancestors` is the modern control) are set by an
Express middleware in the server entry that runs first, so they reach
**every** response: documents, `.data`, resource routes (`nosniff` matters
most on the image routes, which serve bytes derived from uploads), static
assets, and 413s. `X-Powered-By` is disabled. Each header is set in
exactly one place, so none is duplicated (research R17). The server
compresses (gzip/deflate, per `Accept-Encoding`) HTML, JS, CSS and `.data`
responses of 1 KB or more; image types are sent as stored (SC-007).

`Cache-Control`: anonymous public HTML `no-cache` (SC-003; keeps the
back/forward cache), anything rendered for an admin session and every
`admin_.*` response `private, no-store`, image hits `private,
max-age=31536000, immutable` (with `Content-Length` and a strong `ETag`
— the content hash — so a forced revalidation is a bodiless 304), Vite's
hashed `/assets/*` `public,
max-age=31536000, immutable`, and the rest of `dist/client` (unhashed
`public/` copies) a 1-hour `max-age`. Reduced-motion is honored in CSS
(FR-010c), not headers.
TLS terminates at the deployment host's reverse proxy; the session cookie's
name and `Secure` attribute follow `PUBLIC_ORIGIN`'s scheme. For `https://`
origins (production) it is `__Host-tms_session` with `Secure`, `Path=/` and
no `Domain`, and only that name is read — so a cookie set by a sibling
subdomain (cookie tossing) can neither shadow nor stand in for it. For the
plain-HTTP local compose stack it is `tms_session` without `Secure`, where
WebKit would otherwise drop the cookie and break sign-in.
