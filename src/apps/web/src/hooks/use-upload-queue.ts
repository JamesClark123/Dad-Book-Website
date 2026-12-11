/**
 * useUploadQueue (T051): reads the module-level upload store through
 * `useSyncExternalStore` (empty server snapshot; the store is created
 * lazily in the browser on the first enqueue — a render never creates
 * one). The subscription is module-level, so a component mounted before
 * the store exists (the admin layout) still sees every change. Exposes
 * enqueue/resume/cancel plus a mounted-only "settled" subscription the
 * library uses to revalidate.
 */

import { useEffect, useSyncExternalStore } from 'react';
import {
  cancelUpload,
  enqueueUploads,
  getServerSnapshot,
  getUploadQueueStore,
  type QueueSnapshot,
  queueSnapshot,
  resumeUploads,
  subscribeToUploadQueue,
  subscribeToUploadsSettled,
} from '../pages/admin-photos/upload-queue.js';

export interface UploadQueue {
  readonly snapshot: QueueSnapshot;
  readonly enqueue: (files: readonly File[], adminId: string) => void;
  readonly resume: () => void;
  readonly cancel: (id: number) => void;
}

const subscribeToSettled = (onSettled: (() => void) | undefined): (() => void) => {
  if (onSettled === undefined) {
    return () => undefined;
  }
  return subscribeToUploadsSettled(onSettled);
};

export const useUploadQueue = (onSettled?: () => void): UploadQueue => {
  const snapshot = useSyncExternalStore(
    subscribeToUploadQueue,
    queueSnapshot,
    getServerSnapshot,
  );
  useEffect(() => subscribeToSettled(onSettled), [onSettled]);
  return {
    snapshot,
    enqueue: enqueueUploads,
    resume: resumeUploads,
    cancel: cancelUpload,
  };
};

/** T046: the admin layout reports the session's admin id to the store from
 * a layout effect (never render), a no-op until a store exists. */
export const observeQueueAdmin = (adminId: string): void => {
  getUploadQueueStore()?.observeAdmin(adminId);
};
