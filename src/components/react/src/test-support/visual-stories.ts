/**
 * The package's viewport-set declaration for visual-regression stories
 * (testing-discipline skill, Viewport coverage): `@tms/components-react` is a
 * reusable component library, so it targets `ALL_VIEWPORTS`. This is the
 * second of the two mandated declaration sites (the first is
 * `.storybook/preview.tsx`); individual story files never name a viewport.
 */

import { ALL_VIEWPORTS } from '@tms/storybook/viewports';
import { visualRegression } from '@tms/storybook/visual';

export const { visual } = visualRegression(ALL_VIEWPORTS);
