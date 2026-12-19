/**
 * `/healthz` (contracts/http.md): 200 iff the server is up, the DB is
 * reachable, and migrations are applied. Zero admin accounts is still 200 —
 * serving the FR-018f 503 pages IS the intended behavior there — and the
 * body is a bare `ok`: degraded reasons go to the logs, never to this
 * public, unauthenticated response.
 */

import { migrationsApplied } from '@tms/main-postgres';
import { getServer } from '../server/app-context.js';
import type { Route } from './+types/healthz';

export const loader = async ({ context }: Route.LoaderArgs) => {
  const { client } = getServer(context);
  // `migrationsApplied` returns false for an unreachable store too.
  if (!(await migrationsApplied(client))) {
    return new Response('unavailable', { status: 503 });
  }
  return new Response('ok', { status: 200 });
};
