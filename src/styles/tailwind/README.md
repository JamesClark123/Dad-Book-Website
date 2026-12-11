# @tms/styles-tailwind

Shared frontend styling: the Tailwind CSS v4 setup and the site's design
tokens. The site ships exactly **one theme** — dark, black and gold — per
FR-010 and Constitution Amendment B (`.claude/rules/theming.md`): tokens are
defined on `:root` directly, with no `.dark` class and no
`prefers-color-scheme` branching.

## Usage

```css
/* a consuming app's or component package's stylesheet */
@import "@tms/styles-tailwind/globals.css";
```

Tailwind v4 reads the theme from the `@theme inline` block, so consumers get
`bg-background`, `text-primary`, `rounded-lg`, … utilities bound to the
tokens.

## Tokens and contrast (FR-010a)

`src/tokens.ts` is the authoritative token table. Every documented
foreground/background pair is asserted against WCAG 2.2 AA (≥ 4.5:1) by the
unit tests (`src/__tests/tokens.test.ts`), which also verify `globals.css`
carries exactly the documented values — the contrast documentation is
executable, so it cannot drift.

## Environment variables

None (Rule VIII does not apply; `env:check` is a no-op).

## Testing

Pure functional code tested with Vitest (`pnpm test:unit`); there is no
component markup in this package (Repository Structure: `styles/`), so there
are no Storybook stories here.
