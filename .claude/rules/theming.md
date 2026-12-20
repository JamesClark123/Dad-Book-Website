# Project Rule: Single Dark Theme

**Status**: Constitution Amendment B (see
`.specify/memory/constitution.md`). Project-local rules win over the shared
rules where they conflict (`CLAUDE.md`).

The site ships exactly **one theme**: dark, black and gold, regardless of
the visitor's system light/dark setting (spec FR-010). No light theme
exists, and none may be added without an owner decision reversing FR-010.

## Consequences for the shared rules

- `testing-discipline.md` requires visual-regression stories "in both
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
  addon is configured.

- `figma-storybook.md` is adjusted the same way for whenever a Figma sync
  is first introduced: the `Theme` collection defines a single `Dark` mode
  (sourced from `:root`; there is no `.dark` class to source a second mode
  from), visual-story frames exist only for the dark exports, and §2's
  "light before dark within each category" ordering is vacuously satisfied.
  Everything else in that rule applies unchanged when a sync begins.
- **Viewport declaration for `@tms/web` (part of this amendment):**
  `testing-discipline.md` and `figma-storybook.md` name `@tms/web` as a
  `WEB_VIEWPORTS` package with no mobile frames — sentences written about
  the rule set's home repository, whose `@tms/web` is a desktop tool. This
  repository's `@tms/web` is a phone-first public site (spec SC-004 names
  ~390 px), so here it declares **`ALL_VIEWPORTS`** per the rules' own
  "surfaces it genuinely targets" principle, its visual stories cover all
  three viewport categories (in the one dark theme), and its future Figma
  pages get mobile frames. This paragraph is the ratified text that
  overrides those two example sentences for this repository.

Everything else in `testing-discipline.md` — the five visual modes, the
viewport catalogue owned by `src/libs/storybook/`, per-category sampling,
explicit named exports, visual stories last in the file — applies unchanged.
