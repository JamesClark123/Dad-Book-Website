# Quickstart: validating the author website end-to-end

Proves the feature works as specified. References: [contracts/http.md](contracts/http.md),
[contracts/ops-cli.md](contracts/ops-cli.md), [data-model.md](data-model.md).

## Prerequisites

- Docker (with compose v2), Node 22 (`.nvmrc`), pnpm via `corepack enable`
  (the exact version comes from the root `package.json` `packageManager`
  pin).
- `pnpm install` at the repo root (installs Husky hooks via `prepare`).
- Per-package `.env` files created from each package's `.env.example`.

## 1. Boot the stack (Rule VII)

```bash
docker compose up --build
```

Expected: PostgreSQL (with migrations applied by the one-shot migrate
service) and the web app come up healthy; `curl -fsS
http://localhost:3000/healthz` returns 200 (`ok` — the zero-admins state is
named in the logs, not the public body). Every page — `/` included — serves only the 503
temporary-error page until seeding (zero admin accounts = failed load,
FR-018f), and the logs name the store and the reason.

## 2. Seed the first admin (FR-018a)

First prove the policy refusal while the store is still empty (the
emptiness check passes, so the password check is what fires): run the
command below with `SEED_ADMIN_PASSWORD='password1234'` — 12 characters,
so it passes the length rule and is refused by the **breached-list** check
(it is in the bundled top-100k list; T013a asserts that, so this step
proves the list is wired up) with a policy message and exit 1
(FR-018d/FR-018a). Then seed for real:

```bash
docker compose run --rm \
  -e SEED_ADMIN_EMAIL=owner@example.com \
  -e SEED_ADMIN_PASSWORD='plum-ladder-quartz-93' \
  web node dist/cli/seed.js
```

Expected: exit 0; `/` now serves the holding page instead of the 503. The
seeded password must be replaced at first sign-in but does not expire
(FR-018d leaves seeding out of the 72 h rule; contracts/ops-cli.md).
Re-running the same command refuses (store not empty) with exit 1 — note
that after this point the emptiness check fires before the password policy,
which is why the weak-password refusal above had to be demonstrated first.

## 3. Pre-launch behavior (FR-011c)

- `curl -s http://localhost:3000/` → holding page with "coming soon" and
  `<meta name="robots" content="noindex">`; HTTP 200; `Cache-Control:
  no-cache`.
- `curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/admin/sign-in`
  → `200` (sign-in sits outside the guarded admin layout, so no redirect
  loop).
- Use `http://localhost:3000`, the local `PUBLIC_ORIGIN`: signing in
  through `http://127.0.0.1:3000` is refused by the origin check, with a
  page naming the right address (contracts/http.md).
- Sign in at `/admin/sign-in` with the seeded credentials → forced to
  `/admin/change-password` (FR-018d); until the password is changed, every
  other admin URL redirects back and every data mutation is refused.
- After changing the password: the admin sees the real Home/About pages
  with "not set" placeholders; a private-window visitor still sees the
  holding page.

## 4. Enter launch content and launch (FR-011d)

In `/admin`: upload a cover and headshot through the photo library. Each
is listed as processing at once and turns ready a few seconds later, and
choosing a file over 20 MB shows the 20 MB message without uploading.
Selecting ten photos at once uploads them all: while the server's queue is
full the library shows "Waiting for the server…", not an error.
Use a JPEG and a real iPhone HEIC (the
HEIC displays upright — not double-rotated — with no GPS metadata in any
served variant — `exiftool` on a downloaded variant shows none — and its
colours match the photo on the phone rather than looking dull, since its
Display P3 colour is converted to sRGB, FR-016e), set alt text, fill
the author's name, the title and blurb, and both bios (the full FR-011d
gate), add one retailer link (`http://…` is refused with an
`https://` suggestion, FR-017a). The launch toggle stays disabled until the
gate passes; then launch.

Expected: a visitor sees the full Home page within a minute (SC-003,
actually immediate); buy buttons open the retailer separately (US1);
"Read more" reaches `/about` (US2); the mobile menu traps focus and closes
on Escape at 390 px (US3); `curl -s http://localhost:3000/ | grep og:` shows
server-rendered share tags (FR-011b).

## 5. Admin lifecycle (US5)

- Add a second admin. While it still has its temporary password, trying to
  remove the **first** admin is refused (FR-019: it would leave no admin
  with a self-set password).
- The second admin signs in (in another browser) and is forced to choose
  their own password (FR-018d); they stay signed in.
- From the first account, set the second admin's password → the second's
  live session ends immediately — their open admin tab bounces to sign-in
  (FR-018c) — and their previous password stops working.
- The second admin signs in with the new temporary password and completes
  the forced change again; now removing the first admin succeeds — the
  handover is complete (SC-006).
- Recovery: `docker compose run --rm -e RECOVER_ADMIN_EMAIL=… -e
  RECOVER_TEMP_PASSWORD=… web node dist/cli/recover.js` resets an existing
  account only; a made-up email refuses with exit 1 (FR-018b).

## 6. Throttling (FR-021)

Six consecutive wrong passwords: responses show growing "try again" delays
capped at 10 s, identical for a nonexistent email (FR-020). A correct
password after the delay succeeds. Restarting the web container
(`docker compose restart web`) does not reset the delay (counters are DB
rows).

## 7. Un-launch (FR-011c)

Switching off after launch shows the short-takedowns warning and asks the
admin to type `take the site offline`; a wrong phrase is refused
server-side. Confirmed: visitors get HTTP **503** with `Retry-After` and "temporarily
unavailable"; previously public image URLs now 404 with `no-store`
(FR-014a); the admin still sees full pages. Nothing leaks through the
framework's data channel: the 503 page's source (hydration payload
included) contains no book title, blurb, or retailer link, and
`curl -s 'http://localhost:3000/about.data?_routes=routes/_site.about'`
returns no biography (FR-014a/FR-011c; research R17). Switching back on restores
everything within the window.

## 8. Automated gates (Rule V)

```bash
pnpm -r run format:check && pnpm -r run lint && pnpm -r run typecheck
pnpm -r run test:unit          # Vitest + Storybook visual modes, ≥90% coverage
pnpm -r run test:integration   # loaders/actions against test Postgres
pnpm -r run env:check
E2E_TARGET=local pnpm -r run test:e2e   # Playwright against the compose stack
```

SC-007's throttled LCP measurement is the separate `perf` Playwright
project (nightly / on demand, research R16):
`E2E_TARGET=local pnpm --filter @tms/web-e2e exec playwright test --project perf`.

All green = the stack-level definition of done for each phase of tasks.md.
