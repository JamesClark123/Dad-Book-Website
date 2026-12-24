# Agent instructions

Instructions for AI coding agents working in this repository.

> `AGENTS.md` and `CLAUDE.md` MUST stay identical. When you change one,
> make the same change to the other in the same commit.

## Required: follow the shared skills

This project follows the shared engineering guidance published as Claude
Code skills in [`.claude/skills/shared/`](.claude/skills/shared/). Each
shared skill is linked into `.claude/skills/<name>/` (pointing at
`shared/custom/<name>` or `shared/third-party/<source>/<name>`), so its
instructions live at `.claude/skills/<name>/SKILL.md`. Claude Code loads a
skill when it is relevant to the task (or when invoked as `/<name>`); skills
are **not** injected into every session. **Before making changes, read the
skills that cover the work and follow them for all work in this
repository.** This applies to every agent (Claude Code, Codex, Cursor,
Copilot, and others), including agents started from a parent or external
directory, which will not discover `.claude/skills/` on their own.

- Start with the [`governance`](.claude/skills/governance/SKILL.md) skill. It
  explains which guidance wins when skills and rules conflict.
- Then read the other skills relevant to your change (e.g. `formatting`,
  `linting`, `type-safety`, `naming-and-layout`, `testing-discipline`,
  `verification-before-merge`, `react-routing`, `react-mvc-fc`).
- This project is a TypeScript pnpm monorepo, so the shared skills apply in
  full.
- If the project's own rules in `.claude/rules/` conflict with the shared
  skills, the project's rules win.

## The shared skills are a git submodule

`.claude/skills/shared/` is a git submodule of
[`JamesClark123/skills`](https://github.com/JamesClark123/skills).
If the directory is empty, initialize it before you start:

```bash
git submodule update --init --recursive
```

**Clones made before the switch to skills** still have the old
`JamesClark123/claude_rules` checkout at `.claude/rules/shared/`. Git does not
delete a removed submodule's working tree on pull, and Claude Code keeps
auto-loading every `.md` file under `.claude/rules/`, so those stale rules
would load into every session alongside the skills. Remove them once, from
the repository root:

```bash
rm -rf .claude/rules/shared "$(git rev-parse --git-path modules/.claude/rules/shared)"
git submodule sync && git submodule update --init --recursive
```

`git rev-parse --git-path` finds the old submodule's git directory in a
normal clone (`.git/modules/…`) and in a linked worktree, where `.git` is a
file and the directory is `.git/worktrees/<name>/modules/…`. If you ever
edited the old checkout, check it first. `git -C .claude/rules/shared status`
shows uncommitted changes, and
`git -C .claude/rules/shared log --oneline --all --reflog --not --remotes`
shows commits that were never pushed, including stashes and commits a later
`git submodule update` left behind. `rm -rf` discards all of them without
asking, because they live in the git directory it removes.

After cleanup, `.claude/rules/` holds only this project's own rule files
(today `server-rendering.md` and `theming.md`); nothing under
`.claude/rules/shared/` belongs there any more.

Do not edit files under `.claude/skills/shared/` from this repository. To
change a shared skill, change it in `JamesClark123/skills` and then update
the submodule pointer here.

## Project overview

- pnpm workspace; packages live at `src/<category>/<name>/` (see
  the [`repository-structure`](.claude/skills/repository-structure/SKILL.md)
  skill).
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

Project-local rules in `.claude/rules/` override the shared skills where they
conflict: `server-rendering.md` (Amendment A — `ssr: true` for
`src/apps/web`) and `theming.md` (Amendment B — the single dark theme and
`ALL_VIEWPORTS` for `@tms/web`).
