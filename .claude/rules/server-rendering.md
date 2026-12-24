# Project Rule: Server Rendering for `src/apps/web`

**Status**: Constitution Amendment A (see
`.specify/memory/constitution.md`). Project-local rules win over the shared
rules where they conflict (`CLAUDE.md`).

The shared skills (`tooling-standards` "Web application framework" and
"Routing"; the `react-routing` skill §1) require every package under `src/apps/` to
be a client-rendered SPA: React Router framework mode with `ssr: false`.
They allow a server-rendering amendment for a documented package-specific
need, naming "SEO, first-paint performance for a public-facing app".

## The amendment

`src/apps/web` — the public author site and its admin panel — is configured
with **`ssr: true`** in `react-router.config.ts`.

**Why this package qualifies** (spec
`specs/jamesloganclark/jam-6-feature-initial-implementation/spec.md`):

- **FR-011b**: page titles, share descriptions, and share images must be in
  the HTML the server sends — link-preview bots and some search crawlers do
  not run JavaScript.
- **FR-011c / FR-014a**: the pre-launch holding page, the post-launch 503,
  and admin-only rendering of the same URL are per-request decisions; a
  static bundle cannot make them.
- **SC-007**: the Home hero must be visible within 2.5 s at p75 on a
  mid-range phone over 4G, including cold starts.

**Why prerendering (within the rules) was rejected**: prerendered pages come
from the build, so every admin save would require a rebuild and redeploy
inside the one-minute SC-003 window, and the prerendered files would still
need FR-011c/FR-014a request-time gating.

## What does NOT change

Everything else in the `react-routing` skill still binds `src/apps/web` in full:

- React Router **framework mode** via `@react-router/dev`'s Vite plugin,
  `react-router.config.ts` with `appDirectory: "src"` and
  `buildDirectory: "dist"`.
- File-convention routes via `flatRoutes()` from `@react-router/fs-routes`;
  the `src/pages/` + `src/routes/` split; routing-agnostic pages.
- Route typegen before `tsc`; `.react-router/` gitignored.
- No alternative router or server-rendering meta-framework (Next.js, Remix
  classic, Astro, …) may be introduced; this amendment changes one flag, not
  the framework.

Because the build output is a Node server rather than a static bundle, the
package's `runtime` container runs that server (`@react-router/serve` or the
framework's server build) instead of serving static files. Loaders, actions,
and resource routes in `src/routes/` execute on that server and are this
app's server-side surface; the `react-routing` skill's "route modules contain only
what the router needs" still applies — business logic lives in pages, and
server-side domain logic lives in the packages the app composes
(`src/libs/`, `src/repositories/`), not in route files.

## Scope

This amendment covers `src/apps/web` only. Any other current or future
package under `src/apps/` remains bound by `ssr: false` unless a further
amendment names it.
