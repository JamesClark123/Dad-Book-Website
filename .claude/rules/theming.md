# Project Rule: Single Dark Theme

**Status**: Constitution Amendment B (see
`.specify/memory/constitution.md`). Project-local rules win over the shared
rules where they conflict (`CLAUDE.md`).

The site ships exactly **one theme**: dark, black and gold, regardless of
the visitor's system light/dark setting (spec FR-010). No light theme
exists, and none may be added without an owner decision reversing FR-010.

## Consequences for the shared rules

- the `testing-discipline` skill requires visual-regression stories "in both
  themes". In this repository that matrix is read as **"in every theme the
  design system defines"**, which is one. A package on `ALL_VIEWPORTS`
  therefore exports **three** visual-regression stories per component
  (`VisualMobileDark`, `VisualTabletDark`, `VisualDesktopDark`), and one on
  `WEB_VIEWPORTS` exports two. Baselines are named
  `<subject>-<category>-dark`.
- The design tokens in `src/styles/` define the dark theme on `:root`
  directly. There is no `.dark` class toggle and no
  `prefers-color-scheme` branching; the one theme is the document default.
- Storybook renders stories in the single dark theme; no theme switcher
  addon is configured. The `storybook` skill's §2 rule that visual exports
  are ordered "narrow-to-wide, light before dark within each category" is
  vacuously satisfied on its light-before-dark half: each category has one
  (dark) export, so the order is simply mobile, tablet, desktop.
- the `figma` skill is adjusted the same way for whenever a Figma sync
  is first introduced: the `Theme` collection defines a single `Dark` mode
  (sourced from `:root`; there is no `.dark` class to source a second mode
  from), visual-story frames exist only for the dark exports, and §3's
  "narrow-to-wide and light-before-dark" frame ordering is vacuously
  satisfied the same way. Everything else in that skill applies unchanged
  when a sync begins.
- **Viewport declaration for `@tms/web` (part of this amendment):**
  the `testing-discipline` skill ("Viewport coverage") and the `storybook`
  skill (§2) name `@tms/web` as a `WEB_VIEWPORTS` package with no mobile
  stories — sentences written about the skill set's home repository, whose
  `@tms/web` is a desktop tool. This repository's `@tms/web` is a
  phone-first public site (spec SC-004 names ~390 px), so here it declares
  **`ALL_VIEWPORTS`** per the skills' own "surfaces it genuinely targets"
  principle, its visual stories cover all three viewport categories (in
  the one dark theme), and its existing `VisualMobileDark` exports and
  baselines are required, not a violation. Because the `figma` skill
  derives frames from stories (it forbids frames for a category the
  package does not target, citing `storybook` §2), its future Figma pages
  get mobile frames too. This paragraph is the ratified text that
  overrides those two example sentences for this repository.

Everything else in the `testing-discipline` skill — the five visual modes, the
viewport catalogue owned by `src/libs/storybook/`, per-category sampling,
explicit named exports, visual stories last in the file — applies unchanged.
