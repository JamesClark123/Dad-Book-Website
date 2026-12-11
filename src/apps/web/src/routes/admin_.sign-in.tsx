/**
 * `/admin/sign-in` (T045), OUTSIDE the authenticated layout (trailing
 * underscore — nested, the guard would redirect it to itself forever).
 * Middleware: store-health + noStore (the POST response carries the new
 * session's Set-Cookie, which a shared cache must never store) + the CSRF
 * origin check (login CSRF). The action runs the full FR-020/FR-021
 * decision in server/sign-in.ts. The page's submit intent is a
 * client-side submission (the redirect that follows is client-side too),
 * so the upload queue survives "sign in again, then press Resume" (T051).
 */

import { useEffect } from 'react';
import { redirect, useNavigation } from 'react-router';
import { env } from '../env.js';
import { useSubmitIntent } from '../hooks/use-router-intents.js';
import { useUploadQueue } from '../hooks/use-upload-queue.js';
import { getUploadQueueStore, waitingCount } from '../pages/admin-photos/upload-queue.js';
import { SignInPage } from '../pages/admin-sign-in/index.js';
import { getServer } from '../server/app-context.js';
import { noStore, originCheck } from '../server/guards.js';
import { serializeSessionCookie, isFullySetUp, readSession } from '../server/session.js';
import { signIn } from '../server/sign-in.js';
import { storeHealthMiddleware, unavailableNoStore } from '../server/store-health.js';
import type { Route } from './+types/admin_.sign-in';

export const middleware: Route.MiddlewareFunction[] = [
  unavailableNoStore,
  storeHealthMiddleware,
  noStore,
  originCheck,
];

export const meta: Route.MetaFunction = () => [
  { title: 'Admin sign-in' },
  { name: 'robots', content: 'noindex' },
];

export const loader = async ({ request, context }: Route.LoaderArgs) => {
  const { client } = getServer(context);
  const session = await readSession(request, client.db);
  if (session !== null) {
    throw redirect(isFullySetUp(session) ? '/admin' : '/admin/change-password');
  }
  return null;
};

export const action = async ({ request, context }: Route.ActionArgs) => {
  const server = getServer(context);
  const form = await request.formData();
  const forwarded = request.headers.get('x-forwarded-for');
  const outcome = await signIn(
    {
      db: server.client.db,
      remoteAddress: server.remoteAddress,
      forwardedFor: forwarded === null ? [] : [forwarded],
      trustProxy: env.TRUST_PROXY,
    },
    {
      email: String(form.get('email') ?? ''),
      password: String(form.get('password') ?? ''),
    },
  );
  if (outcome.kind === 'refused') {
    return { error: outcome.message };
  }
  throw redirect(outcome.mustChangePassword ? '/admin/change-password' : '/admin', {
    headers: {
      'Set-Cookie': serializeSessionCookie(outcome.token, env.PUBLIC_ORIGIN),
    },
  });
};

export default function SignInRoute({ actionData }: Route.ComponentProps) {
  const queue = useUploadQueue();
  // Note (d): this page renders only for signed-out visitors (the loader
  // redirects valid sessions), so mounting pauses a running store — the
  // in-flight request's result still applies when it lands.
  useEffect(() => getUploadQueueStore()?.pauseForSignIn(), []);
  const onSubmit = useSubmitIntent();
  const submitting = useNavigation().state === 'submitting';
  return (
    <SignInPage
      error={actionData?.error ?? null}
      waitingUploads={waitingCount(queue.snapshot)}
      onSubmit={onSubmit}
      submitting={submitting}
    />
  );
}
