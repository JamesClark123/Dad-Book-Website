/**
 * The package's viewport-set declaration (`testing-discipline.md`; Amendment
 * B in `.claude/rules/theming.md`): this repository's `@tms/web` is a
 * phone-first public site, so it declares ALL_VIEWPORTS — the ratified
 * override of the rule set's `WEB_VIEWPORTS` example sentences. The other
 * declaration site is `.storybook/preview.tsx`.
 */

import { ALL_VIEWPORTS } from '@tms/storybook/viewports';
import { visualRegression } from '@tms/storybook/visual';

export const { visual } = visualRegression(ALL_VIEWPORTS);
