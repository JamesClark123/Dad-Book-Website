/**
 * `/admin/sign-out` (T045), OUTSIDE the authenticated layout so a
 * `must_change_password` holder on a shared machine can still end their
 * session (FR-018d). POST-only (contracts/http.md): deletes the session row
 * and clears the cookie; a GET just goes to sign-in.
 */

import { deleteSessionByTokenHash } from '@tms/main-postgres';
import { redirect } from 'react-router';
import { env } from '../env.js';
import { getServer } from '../server/app-context.js';
import { noStore, originCheck } from '../server/guards.js';
import {
  clearSessionCookie,
  hashSessionToken,
  sessionTokenFromRequest,
} from '../server/session.js';
import { storeHealthMiddleware, unavailableNoStore } from '../server/store-health.js';
import type { Route } from './+types/admin_.sign-out';

export const middleware: Route.MiddlewareFunction[] = [
  unavailableNoStore,
  storeHealthMiddleware,
  noStore,
  originCheck,
];

export const loader = () => redirect('/admin/sign-in');

export const action = async ({ request, context }: Route.ActionArgs) => {
  const { client } = getServer(context);
  const token = sessionTokenFromRequest(request);
  if (token !== null) {
    await deleteSessionByTokenHash(client.db, hashSessionToken(token));
  }
  throw redirect('/admin/sign-in', {
    headers: { 'Set-Cookie': clearSessionCookie(env.PUBLIC_ORIGIN) },
  });
};
