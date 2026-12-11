# @tms/components-react

The design system's vendored shadcn/ui primitives (research R11): Button,
Input, Label, Textarea, Dialog, AlertDialog, Sheet, and DropdownMenu, styled
exclusively by `@tms/styles-tailwind` tokens in the single dark theme
(Amendment B, `.claude/rules/theming.md`).

## Testing (Rule VI)

`test:unit` runs every story through the five visual modes in Vitest
browser mode (chromium via Playwright): render, snapshot, accessibility
(axe), interaction, and visual regression at the three `ALL_VIEWPORTS`
categories. Baselines live in `src/ui/__stories/__screenshots__/`;
regenerate with `UPDATE_SCREENSHOTS=1 pnpm test:unit`. First run locally:
`pnpm exec playwright install --with-deps chromium`.

The vitest config imports `@tms/storybook`'s browser commands by RELATIVE
path: Vitest loads configs in plain Node, which cannot execute a linked
workspace package's `.ts` sources.

## Environment variables

None (Rule VIII; `env:check` is a no-op).
