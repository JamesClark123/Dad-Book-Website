/**
 * The sign-out form's submit handler (T051): reads the upload queue AT
 * CLICK TIME (never a render-time snapshot, which can be stale), asks
 * "N photos haven't uploaded yet. Sign out and discard them?" while files
 * are unsent or in flight — adding that the one uploading now may still
 * appear — and cancels the submit on "no". Otherwise it clears the store
 * (aborting any request) and lets the sign-out POST go.
 */

import type { FormEvent } from 'react';
import { getUploadQueueStore, queueSnapshot, waitingCount } from './upload-queue.js';

export const signOutQuestion = (waiting: number, inFlight: boolean): string =>
  `${waiting} photo${waiting === 1 ? ' hasn’t' : 's haven’t'} uploaded yet. ` +
  `Sign out and discard them?${
    inFlight ? ' (The photo uploading now may still appear in the library.)' : ''
  }`;

export const confirmSignOut = (event: FormEvent<HTMLFormElement>): void => {
  const snapshot = queueSnapshot();
  const waiting = waitingCount(snapshot);
  if (waiting > 0) {
    const inFlight = snapshot.files.some((entry) => entry.state === 'uploading');
    if (!window.confirm(signOutQuestion(waiting, inFlight))) {
      event.preventDefault();
      return;
    }
  }
  getUploadQueueStore()?.clear(null);
};
