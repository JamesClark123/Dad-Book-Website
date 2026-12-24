# @tms/storybook

The single source of the predefined viewport catalogue every workshop
renders at, and of the shared visual-testing helpers (the
[`tooling-standards`](../../../.claude/skills/tooling-standards/SKILL.md) and
[`testing-discipline`](../../../.claude/skills/testing-discipline/SKILL.md)
skills, Viewport coverage).

## Subpaths

- **`@tms/storybook/viewports`** — the catalogue (mobile 390×844, tablet
  768×1024, desktop 1440×900), the `ALL_VIEWPORTS` / `WEB_VIEWPORTS` sets,
  and `viewportParameters(set)` for `.storybook/preview.tsx`.
- **`@tms/storybook/visual`** — `visualRegression(set)` (declared in each
  package's `src/test-support/visualStories.ts`), the `testStories(subject,
  stories)` runner covering Rule VI's five visual modes in Vitest browser
  mode, and the shared `expectVisualMatch` / `expectSnapshotMatch`
  assertions. Browser-only.
- **`@tms/storybook/commands`** — `storybookCommands`, the Vitest browser
  custom commands a consuming package registers under
  `test.browser.commands`; `tmsVisualMatch` performs the baseline comparison
  in the Node process.

## How a package consumes it

```ts
// vitest.config.ts (browser project)
import { storybookCommands } from '@tms/storybook/commands';
// …
browser: { enabled: true, provider: 'playwright', commands: storybookCommands, … }
```

```ts
// src/test-support/visualStories.ts — the second declaration site
import { ALL_VIEWPORTS } from '@tms/storybook/viewports';
import { visualRegression } from '@tms/storybook/visual';
export const { visual } = visualRegression(ALL_VIEWPORTS);
```

```tsx
// src/ui/__tests/button.test.tsx
import { testStories } from '@tms/storybook/visual';
import * as stories from '../__stories/button.stories.js';
testStories('button', stories);
```

Baselines land in `__stories/__screenshots__/<file>.stories.tsx/` named
`<subject>-<category>-dark` (single dark theme, Amendment B). A missing
baseline is created on first run; `UPDATE_SCREENSHOTS=1` regenerates them; a
mismatch writes `.actual.png` and `.diff.png` beside the baseline.

Capture and compare baselines only inside the pinned Playwright image that
CI's gates job runs in. The design system uses system font stacks, so a
capture taken on a laptop or a bare runner differs from CI's by more than the
1% tolerance. From the repo root:

```bash
scripts/in-playwright-image.sh src/apps/web pnpm run test:unit
UPDATE_SCREENSHOTS=1 scripts/in-playwright-image.sh src/apps/web pnpm run test:unit
```

The image tag and digest in that script must match `.github/workflows/ci.yml`
and the `playwright` version in `pnpm-lock.yaml`.

Captures are taken at true size and in full. Each consuming package runs its
browser suite with `storybookBrowserInstance` (from `./commands`), whose outer
page (`VISUAL_OUTER_PAGE`, 1600×4000) is larger than any viewport, so Vitest
never scales the test iframe. Before capturing, the visual test grows the
iframe to the story's full height at the category's width. A story taller
than its viewport is therefore captured in full, rather than with whatever
Chromium had painted below the fold.

## Coverage exclusions (declared per Rule VI)

`src/visual/test-stories.tsx` and the `src/visual/index.ts` barrel are
excluded from this package's coverage: they import `@vitest/browser/context`
and can only execute inside a consuming package's browser-mode suite, where
they run on every story. Everything they compose — naming, classification,
normalization, PNG comparison, and the `tmsVisualMatch` command — is
unit-tested here in Node at the 90% floors.

## Environment variables

None read at runtime (Rule VIII; `env:check` is a no-op).
`UPDATE_SCREENSHOTS=1` is a test-time switch for regenerating baselines, not
server configuration.
