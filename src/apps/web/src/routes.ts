import { flatRoutes } from '@react-router/fs-routes';

// File-convention routing only (react-routing skill §3); tests colocated in
// `src/routes/__tests/` are not routes.
export default flatRoutes({
  ignoredRouteFiles: ['**/__tests/**', '**/.*'],
});
