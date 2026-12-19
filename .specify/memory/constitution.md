<!--
Sync Impact Report (initial ratification, 2026-12-08)
- Version change: unfilled template → 1.0.0
- Principles: I–VIII summarize the corresponding .claude/rules/shared/
  files (pinned submodule commit), which are incorporated by reference as
  the authoritative text; all other shared rule files are incorporated the
  same way, governance.md included (its procedure is restated in
  Governance below).
- Added sections: Project Amendments (A: ssr: true for src/apps/web;
  B: single-dark-theme visual-testing matrix), Development Workflow.
- Removed sections: none (template placeholders replaced).
- Templates touched: none; .specify/templates/* remain stock.
- Deferred items: none.
-->
# Dad's Book Website Constitution

## Core Principles

The normative core of this constitution is the shared rule set vendored at
`.claude/rules/shared/` (the `JamesClark123/claude_rules` submodule, applied
at the commit this repository pins). Those files are incorporated here by
reference and carry constitutional force exactly as written. In particular:

### I. Automated Formatting Is the Source of Truth

Biome formats all committed source; manual formatting decisions are not
permitted (`formatting.md`).

### II. Linting Is Non-Negotiable

Biome lint errors fail CI; warnings are triaged or suppressed inline with a
justification (`linting.md`).

### III. Type Safety

All TypeScript compiles under `"strict": true`; `any` only at documented
external boundaries; `@ts-ignore` is forbidden in favor of
`@ts-expect-error -- <reason>` (`type-safety.md`).

### IV. Consistent Naming and File Layout

Kebab-case files and directories, PascalCase types/components, camelCase
values, `UPPER_SNAKE_CASE` exported constants, `@tms/<kebab-name>` package
names, `src/` → `dist/`, `__tests/` and `__stories/` colocation
(`naming-and-layout.md`).

### V. Verification Before Merge

`format:check`, `lint`, `typecheck`, `test:unit`, `test:integration`,
`test:e2e`, and `env:check` gate every PR, with the Husky pre-commit hook
running the fast subset locally (`verification-before-merge.md`).

### VI. Multi-Level Testing Discipline

Unit (Vitest + the five Storybook visual modes), integration (Vitest + MSW +
Storybook interaction), E2E (Playwright for apps, supertest for services),
and stress (artillery, services only) layers, with 90% per-package coverage
floors on all four metrics via `@vitest/coverage-v8`
(`testing-discipline.md`). See the Single-Theme Amendment below for how the
visual-story theme matrix applies to this project.

### VII. Containerized Deployment Surface

Every app and service ships a `Dockerfile` and a per-package
`docker-compose.yml`; the repo-root `docker-compose.yml` is an `include:`
index and `docker compose up` boots the whole stack, which is also the local
E2E target (`containerized-deployment.md`).

### VIII. Environment Variable Discipline

Per-package `.env` (untracked) + `.env.example` (tracked) + a single
Zod-parsed `env.ts`; no `process.env` reads outside it; `env:check` enforces
schema/example sync (`environment-variables.md`).

The remaining shared files — `governance.md`, `repository-structure.md`,
`development-workflow.md`, `tooling-standards.md`, `coding-conventions.md`,
`git-conventions.md`, `pr-conventions.md`, `react-mvc-fc.md`,
`react-routing.md`, `redux-state.md`, `rtk-query.md`, and
`figma-storybook.md` — bind with the same force for the concerns they govern.
Rules that govern a technology this repository does not use (e.g. Redux
Toolkit, RTK Query, GraphQL, Figma sync) impose no obligations until that
technology is introduced, at which point they apply in full.

## Project Amendments

Per `CLAUDE.md`, project-local rules in `.claude/rules/` (outside `shared/`)
win over the shared rules where they conflict. This project ratifies two
such amendments, each recorded as a rule file:

### Amendment A — Server rendering for `src/apps/web`

`.claude/rules/server-rendering.md`. `tooling-standards.md` and
`react-routing.md` require apps to be client-rendered SPAs (`ssr: false`)
unless a documented package-specific need — they name "SEO, first-paint
performance for a public-facing app" — justifies an amendment. The public
author site has exactly that need (spec FR-011b, FR-011c, SC-007:
link-preview bots that do not run JavaScript, per-request holding-page/503
behavior, and a 2.5 s hero on a mid-range phone). The amendment enables
`ssr: true` for the `src/apps/web` package only, keeping React Router
framework mode and every other requirement of `react-routing.md` intact.
Every other current and future app package remains bound by `ssr: false`.

### Amendment B — Single-theme visual testing

`.claude/rules/theming.md`. The site ships exactly one dark black-and-gold
theme (spec FR-010); no light theme exists. `testing-discipline.md`'s
"both themes" visual-regression matrix is read as "every theme the design
system defines": packages in this repository export one visual-regression
story per targeted viewport category in the single dark theme, with
baselines named `<subject>-<category>-dark`. The amendment also ratifies
this repository's `@tms/web` as an `ALL_VIEWPORTS` package, overriding the
shared rules' `WEB_VIEWPORTS` example sentences that name a package of the
same name in the rule set's home repository.

Both amendments were proposed in the JAM-6 plan-phase PR; the owner's
approval of that PR is the approval the governance procedure requires.

## Development Workflow

- All work follows the Spec Kit flow: spec → plan → tasks → implementation,
  with artifacts under `specs/<branch-name>/`.
- Changes reach `main` as stacks of single-commit PRs per
  `pr-conventions.md` and `git-conventions.md`.
- Plans generated via `/speckit-plan` MUST gate on the Constitution Check
  section against the rules above; violations MUST be recorded in the plan's
  Complexity Tracking table with explicit justification, or the plan revised
  to comply.

## Governance

This constitution supersedes ad-hoc style preferences and individual
contributor habits. When code, review feedback, or tooling configuration
conflicts with it, the constitution wins until amended.

**Amendment procedure** (mirrors `.claude/rules/shared/governance.md`):

1. Open a PR that modifies `.specify/memory/constitution.md` and the
   affected rule file(s) under `.claude/rules/`. Shared rules are amended in
   the `claude_rules` repository and re-pinned; project-local amendments add
   or change files in `.claude/rules/` outside `shared/`.
2. Include a Sync Impact Report as an HTML comment at the top of
   `.specify/memory/constitution.md` describing the version bump, changed
   principles, and templates touched (as `governance.md` requires), and
   summarize it in the PR description.
3. Bump the version per semantic versioning: MAJOR for removals,
   backwards-incompatible redefinitions, or changes to this governance
   procedure itself; MINOR for new or materially expanded principles;
   PATCH for clarifications.
4. Update **Last Amended** to the merge date.

**Compliance review**: Reviewers MUST confirm constitutional compliance
before approving a PR.

**Version**: 1.0.0 | **Ratified**: 2026-12-08 | **Last Amended**: 2026-12-08
