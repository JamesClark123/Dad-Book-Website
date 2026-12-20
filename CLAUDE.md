# Agent instructions

Instructions for AI coding agents working in this repository.

> `AGENTS.md` and `CLAUDE.md` MUST stay identical. When you change one,
> make the same change to the other in the same commit.

## Required: follow the shared rules

This project follows the shared rule set in
[`.claude/rules/shared/`](.claude/rules/shared/). **Read those rules before
making changes and follow them for all work in this repository.** This
applies to every agent (Claude Code, Codex, Cursor, Copilot, and others),
including agents started from a parent or external directory, which will not
load `.claude/rules/` automatically.

- Start with [`governance.md`](.claude/rules/shared/governance.md). It explains
  which rule wins when rules conflict.
- Then read the rest of the files in `.claude/rules/shared/`.
- This project is a TypeScript pnpm monorepo, so the shared rules apply in
  full.
- If the project's own rules in `.claude/rules/` (outside `shared/`) conflict
  with the shared rules, the project's rules win.

## The rules are a git submodule

`.claude/rules/shared/` is a git submodule of
[`JamesClark123/claude_rules`](https://github.com/JamesClark123/claude_rules).
If the directory is empty, initialize it before you start:

```bash
git submodule update --init --recursive
```

Do not edit files under `.claude/rules/shared/` from this repository. To
change a shared rule, change it in `claude_rules` and then update the
submodule pointer here.

## Project overview

- pnpm workspace; packages live at `src/<category>/<name>/` (see
  [`repository-structure.md`](.claude/rules/shared/repository-structure.md)).
- Workspace globs: `pnpm-workspace.yaml`
- Workspace-wide scripts run with `pnpm -r run <script>` from the root.

### Packages

- `src/apps/web` — the author site + admin panel (server-rendered React
  Router, Amendment A) and its one-shot CLIs (`dist/cli/{seed,recover,
  images-selftest}.js`).
- `src/apps/web-e2e` — the Playwright E2E package (`E2E_TARGET` contract).
- `src/components/react` — vendored shadcn/ui primitives (`@tms/components-react`).
- `src/libs/domain` — pure domain logic (validation, throttling math,
  rich-text schema/renderer, per-field change detection).
- `src/libs/images` — the image pipeline (pre-flight, worker process, pool).
- `src/libs/storybook` — the shared viewport catalogue + visual-test harness.
- `src/repositories/main-postgres` — Drizzle schema, migrations, and every
  database-touching function.
- `src/styles/tailwind` — the Tailwind v4 setup and the single dark
  black-and-gold token set (Amendment B).

### Running the stack

`docker compose up --build` from the repo root boots Postgres, the
migration one-shot, and the web app on `http://localhost:3000` (Rule VII).
Seed the first admin with the one-shot CLI (contracts/ops-cli.md):

```bash
docker compose run --rm \
  -e SEED_ADMIN_EMAIL=you@example.com -e SEED_ADMIN_PASSWORD='…12+ chars…' \
  web node dist/cli/seed.js
```

### Constitution amendments

Project-local rules in `.claude/rules/` override the shared set where they
conflict: `server-rendering.md` (Amendment A — `ssr: true` for
`src/apps/web`) and `theming.md` (Amendment B — the single dark theme and
`ALL_VIEWPORTS` for `@tms/web`).
