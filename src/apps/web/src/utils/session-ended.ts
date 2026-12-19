/**
 * Client side of the guards' session-ended refusal (server/guards.ts;
 * contracts/http.md "An admin form that gets the 401…"). The guard answers
 * a single-fetch action with plain JSON `{ sessionEnded: true }` and status
 * 401/403 — not React Router's encoded payload — so the client's fetch
 * throws an ErrorResponse that would land on the route's error boundary and
 * wipe the form. A route's `clientAction` wraps its `serverAction` with
 * `withSessionEnded`, which turns exactly that refusal into ordinary action
 * data `{ sessionEnded: true }` with status 401: the page stays mounted
 * (values kept), and the 4xx status skips loader revalidation, which would
 * otherwise redirect the whole page to sign-in.
 */

import { data, isRouteErrorResponse } from 'react-router';

export interface SessionEndedData {
  readonly sessionEnded: true;
}

type SessionEndedResult = ReturnType<typeof data<SessionEndedData>>;

/** A refusal's body: decoded data as-is, or the raw text of a non-encoded
 * response parsed as JSON (null when it isn't JSON). */
export const parseRefusalBody = (body: unknown): unknown => {
  if (typeof body !== 'string') {
    return body;
  }
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
};

const carriesSessionEnded = (body: unknown): boolean =>
  typeof body === 'object' &&
  body !== null &&
  (body as { sessionEnded?: unknown }).sessionEnded === true;

/** True for the guards' 401/403 `{ sessionEnded: true }` refusal. */
export const isSessionEndedError = (error: unknown): boolean =>
  isRouteErrorResponse(error) &&
  (error.status === 401 || error.status === 403) &&
  carriesSessionEnded(parseRefusalBody(error.data));

/** Runs the server action; the guards' session-ended refusal becomes data. */
export const withSessionEnded = async <T>(
  serverAction: () => Promise<T>,
): Promise<T | SessionEndedResult> => {
  try {
    return await serverAction();
  } catch (error) {
    if (!isSessionEndedError(error)) {
      throw error;
    }
    return data({ sessionEnded: true }, { status: 401 });
  }
};
