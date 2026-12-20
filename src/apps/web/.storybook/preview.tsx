import type { Preview } from '@storybook/react';
import { ALL_VIEWPORTS, viewportParameters } from '@tms/storybook/viewports';

import '../src/app.css';

/**
 * Workshop preview: ALL_VIEWPORTS (Amendment B — this `@tms/web` is a
 * phone-first public site), single dark theme.
 */
const preview: Preview = {
  parameters: {
    ...viewportParameters(ALL_VIEWPORTS),
  },
};

export default preview;
