/**
 * The library's alt-text / removal request (`POST /admin/photos/:id`) and
 * the classification of its answer: only a 401/403 whose JSON says
 * `sessionEnded` is "your session has ended"; a 503 is the store being
 * unavailable; anything else outside the action's JSON (a 500, the HTML
 * origin refusal, a proxy page) is a generic "couldn't save"; a network
 * failure says the server couldn't be reached.
 */

import type { PhotoActionOutcome } from '../admin-photos-page.js';

export const SESSION_ENDED_ACTION_MESSAGE =
  'Your session has ended. Sign in again, then retry.';
export const STORE_UNAVAILABLE_ACTION_MESSAGE =
  'The site’s database is unavailable right now. Try again shortly.';
export const ACTION_FAILED_MESSAGE = 'Couldn’t save — try again.';
export const NETWORK_ACTION_MESSAGE = 'Couldn’t reach the server. Try again.';

const readJson = async (response: Response): Promise<unknown> => {
  try {
    return await response.json();
  } catch {
    return null;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const toOutcome = (body: unknown): PhotoActionOutcome | null => {
  if (!isRecord(body) || typeof body.ok !== 'boolean') {
    return null;
  }
  return typeof body.message === 'string'
    ? { ok: body.ok, message: body.message }
    : { ok: body.ok };
};

export const photoActionOutcome = async (
  response: Response,
): Promise<PhotoActionOutcome> => {
  const body = await readJson(response);
  const sessionEnded = isRecord(body) && body.sessionEnded === true;
  if ((response.status === 401 || response.status === 403) && sessionEnded) {
    return { ok: false, message: SESSION_ENDED_ACTION_MESSAGE };
  }
  if (response.status === 503) {
    return { ok: false, message: STORE_UNAVAILABLE_ACTION_MESSAGE };
  }
  const outcome = response.ok ? toOutcome(body) : null;
  return outcome ?? { ok: false, message: ACTION_FAILED_MESSAGE };
};

const formOf = (body: Readonly<Record<string, string>>): FormData => {
  const form = new FormData();
  for (const [key, value] of Object.entries(body)) {
    form.set(key, value);
  }
  return form;
};

export const postPhotoAction = async (
  photoId: string,
  body: Readonly<Record<string, string>>,
): Promise<PhotoActionOutcome> => {
  let response: Response;
  try {
    response = await fetch(`/admin/photos/${photoId}`, {
      method: 'POST',
      body: formOf(body),
      redirect: 'manual',
    });
  } catch {
    return { ok: false, message: NETWORK_ACTION_MESSAGE };
  }
  return photoActionOutcome(response);
};
