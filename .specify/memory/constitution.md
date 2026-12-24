<!--
Sync Impact Report (amendment, 2026-12-24)
- Version change: 1.0.0 → 1.0.1 (PATCH: wording-only clarification)
- Change: the shared rule set moved from the `JamesClark123/claude_rules`
  submodule at .claude/rules/shared/ to the `JamesClark123/skills`
  submodule at .claude/skills/shared/, exposed as Claude Code skills linked
  into .claude/skills/<name>/SKILL.md. Principle references now name skills
  (`formatting.md` → `formatting` skill, etc.; `figma-storybook.md` →
  `figma` + `storybook` skills; `react-mvc-fc.md` → `react-mvc-fc` skill).
  No principle's obligations changed.
- Modified principles: I–VIII (citation wording only); Core Principles
  preamble, Project Amendments, and Governance amendment procedure updated
  to point at the skills submodule.
- Added/removed sections: none.
- Why PATCH, although step 1 of the amendment procedure was edited: the
  procedure's steps and obligations are unchanged. Shared guidance is still
  amended upstream and re-pinned by submodule, and project-local amendments
  still live in `.claude/rules/`; only the upstream repository's name and
  the pin's path changed. Moving the shared text from always-loaded rule
  files to on-demand skills changes how it reaches an agent, not what it
  requires: each SKILL.md is incorporated by reference with the same force
  as the rule file it replaces. So this is the "clarification" case of
  step 3, not a "change to this governance procedure itself" (MAJOR).
- Amendment B: `.claude/rules/theming.md` now names the `testing-discipline`
  and `storybook` skills as the ones whose `@tms/web` WEB_VIEWPORTS
  sentences it overrides (the old `figma-storybook.md` sentence moved to
  `storybook` §2), and cites `figma` §3 / `storybook` §2 for the
  light-before-dark ordering. The override's substance is unchanged.
- Templates touched: none; .specify/templates/* remain stock (no rule-file
  references).
- Deferred items: none.

Prior report (initial ratification, 2026-12-08): version unfilled template
→ 1.0.0; Principles I–VIII summarize the shared rules; added Project
Amendments (A, B) and Development Workflow.
-->
# Dad's Book Website Constitution

## Core Principles

The normative core of this constitution is the shared skill set vendored at
`.claude/skills/shared/` (the `JamesClark123/skills` submodule, applied at
the commit this repository pins) and linked into `.claude/skills/<name>/`.
Each skill's `SKILL.md` is incorporated here by reference and carries
constitutional force exactly as written. In particular:

### I. Automated Formatting Is the Source of Truth

Biome formats all committed source; manual formatting decisions are not
permitted (`formatting` skill).

### II. Linting Is Non-Negotiable

Biome lint errors fail CI; warnings are triaged or suppressed inline with a
justification (`linting` skill).

### III. Type Safety

All TypeScript compiles under `"strict": true`; `any` only at documented
external boundaries; `@ts-ignore` is forbidden in favor of
`@ts-expect-error -- <reason>` (`type-safety` skill).

### IV. Consistent Naming and File Layout

Kebab-case files and directories, PascalCase types/components, camelCase
values, `UPPER_SNAKE_CASE` exported constants, `@tms/<kebab-name>` package
names, `src/` → `dist/`, `__tests/` and `__stories/` colocation
(`naming-and-layout` skill).

### V. Verification Before Merge

`format:check`, `lint`, `typecheck`, `test:unit`, `test:integration`,
`test:e2e`, and `env:check` gate every PR, with the Husky pre-commit hook
running the fast subset locally (`verification-before-merge` skill).

### VI. Multi-Level Testing Discipline

Unit (Vitest + the five Storybook visual modes), integration (Vitest + MSW +
Storybook interaction), E2E (Playwright for apps, supertest for services),
and stress (artillery, services only) layers, with 90% per-package coverage
floors on all four metrics via `@vitest/coverage-v8`
(`testing-discipline` skill). See the Single-Theme Amendment below for how the
visual-story theme matrix applies to this project.

### VII. Containerized Deployment Surface

Every app and service ships a `Dockerfile` and a per-package
`docker-compose.yml`; the repo-root `docker-compose.yml` is an `include:`
index and `docker compose up` boots the whole stack, which is also the local
E2E target (`containerized-deployment` skill).

### VIII. Environment Variable Discipline

Per-package `.env` (untracked) + `.env.example` (tracked) + a single
Zod-parsed `env.ts`; no `process.env` reads outside it; `env:check` enforces
schema/example sync (`environment-variables` skill).

The remaining shared skills — `governance`, `repository-structure`,
`development-workflow`, `tooling-standards`, `coding-conventions`,
`git-conventions`, `pr-conventions`, `react-mvc-fc`, `react-routing`,
`redux-state`, `rtk-query`, `figma`, and `storybook` — bind with the same
force for the concerns they govern.
Skills that govern a technology this repository does not use (e.g. Redux
Toolkit, RTK Query, GraphQL, Figma sync) impose no obligations until that
technology is introduced, at which point they apply in full.

## Project Amendments

Per `CLAUDE.md`, project-local rules in `.claude/rules/` win over the shared
skills where they conflict. This project ratifies two
such amendments, each recorded as a rule file:

### Amendment A — Server rendering for `src/apps/web`

`.claude/rules/server-rendering.md`. The `tooling-standards` and
`react-routing` skills require apps to be client-rendered SPAs (`ssr: false`)
unless a documented package-specific need — they name "SEO, first-paint
performance for a public-facing app" — justifies an amendment. The public
author site has exactly that need (spec FR-011b, FR-011c, SC-007:
link-preview bots that do not run JavaScript, per-request holding-page/503
behavior, and a 2.5 s hero on a mid-range phone). The amendment enables
`ssr: true` for the `src/apps/web` package only, keeping React Router
framework mode and every other requirement of the `react-routing` skill
intact. Every other current and future app package remains bound by `ssr: false`.

### Amendment B — Single-theme visual testing

`.claude/rules/theming.md`. The site ships exactly one dark black-and-gold
theme (spec FR-010); no light theme exists. The `testing-discipline`
skill's "both themes" visual-regression matrix is read as "every theme the
design system defines": packages in this repository export one visual-regression
story per targeted viewport category in the single dark theme, with
baselines named `<subject>-<category>-dark`. The amendment also ratifies
this repository's `@tms/web` as an `ALL_VIEWPORTS` package, overriding the
shared skills' `WEB_VIEWPORTS` example sentences (in the `testing-discipline`
and `storybook` skills) that name a package of the same name in the skill
set's home repository.

Both amendments were proposed in the JAM-6 plan-phase PR; the owner's
approval of that PR is the approval the governance procedure requires.

## Development Workflow

- All work follows the Spec Kit flow: spec → plan → tasks → implementation,
  with artifacts under `specs/<branch-name>/`.
- Changes reach `main` as stacks of single-commit PRs per
  the `pr-conventions` and `git-conventions` skills.
- Plans generated via `/speckit-plan` MUST gate on the Constitution Check
  section against the principles and skills above; violations MUST be recorded in the plan's
  Complexity Tracking table with explicit justification, or the plan revised
  to comply.

## Governance

This constitution supersedes ad-hoc style preferences and individual
contributor habits. When code, review feedback, or tooling configuration
conflicts with it, the constitution wins until amended.

**Amendment procedure** (mirrors the `governance` skill,
`.claude/skills/governance/SKILL.md`):

1. Open a PR that modifies `.specify/memory/constitution.md` and the
   affected rule or skill file(s). Shared skills are amended in the
   `JamesClark123/skills` repository and the `.claude/skills/shared/`
   submodule re-pinned; project-local amendments add or change files in
   `.claude/rules/`.
2. Include a Sync Impact Report as an HTML comment at the top of
   `.specify/memory/constitution.md` describing the version bump, changed
   principles, and templates touched (as the `governance` skill requires), and
   summarize it in the PR description.
3. Bump the version per semantic versioning: MAJOR for removals,
   backwards-incompatible redefinitions, or changes to this governance
   procedure itself; MINOR for new or materially expanded principles;
   PATCH for clarifications.
4. Update **Last Amended** to the merge date.

**Compliance review**: Reviewers MUST confirm constitutional compliance
before approving a PR.

**Version**: 1.0.1 | **Ratified**: 2026-12-08 | **Last Amended**: 2026-12-24
