import type { Preview } from '@storybook/react';
import { ALL_VIEWPORTS, viewportParameters } from '@tms/storybook/viewports';

import '@tms/styles-tailwind/globals.css';

/**
 * Workshop preview: the package's `ALL_VIEWPORTS` declaration for the
 * toolbar (the first of the two mandated declaration sites; the second is
 * `src/test-support/visual-stories.ts`), rendered in the single dark theme.
 */
const preview: Preview = {
  parameters: {
    ...viewportParameters(ALL_VIEWPORTS),
  },
};

export default preview;
