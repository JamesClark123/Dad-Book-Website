/**
 * Client side of the content edit forms' save refusals (admin.book,
 * admin.author, admin.site). A route's `clientAction` wraps its
 * `serverAction` with `withEditFormRefusals`, so a save the server could not
 * make keeps the form mounted with the admin's unsaved edits:
 * - the guards' session-ended refusal becomes `{ sessionEnded: true }`
 *   (`withSessionEnded`);
 * - the store-health middleware's 503 (`{ storeUnavailable: true }`, thrown
 *   before the action runs, so nothing was written) becomes the form error
 *   `SAVE_FAILED_MESSAGE` with status 503 instead of landing on the layout's
 *   temporary-error boundary. The non-2xx status skips loader revalidation,
 *   whose loaders would throw against the same unavailable store.
 * Page loads (GET) are untouched: a down store still renders the 503 page.
 */

import { data, isRouteErrorResponse } from 'react-router';
import { parseRefusalBody, withSessionEnded } from './session-ended.js';

/** Shown when a save could not be made; the server action uses it too. */
export const SAVE_FAILED_MESSAGE =
  'Your changes couldn’t be saved just now. Nothing was changed — please try again.';

export const STORE_UNAVAILABLE_STATUS = 503;

const carriesStoreUnavailable = (body: unknown): boolean =>
  typeof body === 'object' &&
  body !== null &&
  (body as { storeUnavailable?: unknown }).storeUnavailable === true;

/** True for `storeHealthMiddleware`'s 503 `{ storeUnavailable: true }`. */
export const isStoreUnavailableError = (error: unknown): boolean =>
  isRouteErrorResponse(error) &&
  error.status === STORE_UNAVAILABLE_STATUS &&
  carriesStoreUnavailable(parseRefusalBody(error.data));

const storeUnavailableResult = () =>
  data({ errors: { form: SAVE_FAILED_MESSAGE } }, { status: STORE_UNAVAILABLE_STATUS });

const withStoreUnavailable = async <T>(serverAction: () => Promise<T>) => {
  try {
    return await serverAction();
  } catch (error) {
    if (!isStoreUnavailableError(error)) {
      throw error;
    }
    return storeUnavailableResult();
  }
};

/** Runs the server action; its session-ended and store-unavailable
 * refusals become action data the form renders inline. */
export const withEditFormRefusals = <T>(serverAction: () => Promise<T>) =>
  withSessionEnded(() => withStoreUnavailable(serverAction));
