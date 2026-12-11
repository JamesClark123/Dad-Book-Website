/**
 * Client entry: React Router's default hydration, preceded by recording the
 * server-rendered form textareas' values, because hydrating a textarea
 * resets what the admin typed into it before the JavaScript loaded
 * (utils/pre-hydration-textareas.ts; the edit forms adopt the record).
 */

import { StrictMode, startTransition } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { HydratedRouter } from 'react-router/dom';
import { recordPreHydrationTextareas } from './utils/pre-hydration-textareas.js';

recordPreHydrationTextareas();

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter />
    </StrictMode>,
  );
});
