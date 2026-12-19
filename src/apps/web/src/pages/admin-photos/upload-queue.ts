/**
 * The queue-aware client upload store (T051; research R8), held at MODULE
 * level so an ErrorBoundary render or a revalidation redirect can't drop
 * it. Importing this module has no side effects: the store is created
 * lazily in the browser on the first enqueue (an admin page view never
 * creates one, note (f)); components read it through `useSyncExternalStore`
 * with an empty server snapshot. Subscriptions are module-level too, so a
 * component that subscribed BEFORE the store existed (the admin layout,
 * mounted before the library's first enqueue) is notified once it does and
 * of every change after. The engine lives in upload-queue-store.ts and the
 * pure model (types, message tables, `pauseVisibleFor`, timing) in
 * upload-queue-model.ts — both re-exported here, the package's one import
 * surface for the queue.
 */

import { EMPTY_QUEUE_SNAPSHOT, type QueueSnapshot } from './upload-queue-model.js';
import { UploadQueueStore } from './upload-queue-store.js';

export * from './upload-queue-model.js';
export { UploadQueueStore } from './upload-queue-store.js';

type Listener = () => void;

let store: UploadQueueStore | null = null;
const listeners = new Set<Listener>();
const settledListeners = new Set<Listener>();

const notify = (targets: ReadonlySet<Listener>): void => {
  for (const listener of targets) {
    listener();
  }
};

const notifyChanged = (): void => notify(listeners);
const notifySettled = (): void => notify(settledListeners);

/** Lazy, browser-only; an admin page view never creates one (note (f)). */
export const getUploadQueueStore = (): UploadQueueStore | null => store;

export const getOrCreateUploadQueueStore = (): UploadQueueStore => {
  if (store !== null) {
    return store;
  }
  store = new UploadQueueStore();
  store.subscribe(notifyChanged);
  store.onSettled(notifySettled);
  notifyChanged();
  return store;
};

/** Snapshot changes, from now on — whether or not the store exists yet. */
export const subscribeToUploadQueue = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Per-upload "settled" events, from now on — store or not. */
export const subscribeToUploadsSettled = (listener: Listener): (() => void) => {
  settledListeners.add(listener);
  return () => settledListeners.delete(listener);
};

/** Test hook: forgets the store (subscribers see the empty snapshot). */
export const resetUploadQueueStore = (): void => {
  store = null;
  notifyChanged();
};

export const queueSnapshot = (): QueueSnapshot =>
  store?.getSnapshot() ?? EMPTY_QUEUE_SNAPSHOT;

export const getServerSnapshot = (): QueueSnapshot => EMPTY_QUEUE_SNAPSHOT;

export const enqueueUploads = (files: readonly File[], adminId: string): void => {
  getOrCreateUploadQueueStore().enqueue(files, adminId);
};

export const resumeUploads = (): void => {
  store?.resume();
};

export const cancelUpload = (id: number): void => {
  store?.cancel(id);
};
