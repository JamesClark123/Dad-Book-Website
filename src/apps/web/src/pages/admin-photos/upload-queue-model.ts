/**
 * The upload queue's pure model (T051): snapshot types, the fixed message
 * tables (codes are never reflected as free text), timing knobs, and
 * `pauseVisibleFor` — the ONE predicate every surface renders the pause
 * through (notes (a)/(f)). Stateless and framework-free; the stateful store
 * class lives in upload-queue.ts.
 */

// Type-only (erased): every pre-flight refusal code must have a message.
import type { PreflightRefusalKind } from '@tms/images';

// FR-016b's client-side pre-send check (the only reliable path for the
// over-limit message). Mirrors @tms/images/limits' MAX_UPLOAD_BYTES without
// importing server code into this module's dependents' test environments.
export const MAX_UPLOAD_BYTES_CLIENT = 20 * 1024 * 1024;

export type QueueFileState =
  | 'waiting'
  | 'uploading'
  | 'done'
  | 'refused'
  | 'maybe-uploaded';

export interface QueueFileEntry {
  readonly id: number;
  readonly name: string;
  readonly state: QueueFileState;
  readonly message: string | null;
}

export type PauseKind = 'session' | 'network' | 'unavailable' | null;

export interface QueueSnapshot {
  readonly files: readonly QueueFileEntry[];
  readonly accountId: string | null;
  readonly paused: boolean;
  readonly pauseKind: PauseKind;
  readonly pauseMessage: string | null;
  readonly busyWaiting: boolean;
  readonly showBusyMessage: boolean;
  readonly notice: string | null;
  readonly enqueueSeq: number;
}

export const EMPTY_QUEUE_SNAPSHOT: QueueSnapshot = {
  files: [],
  accountId: null,
  paused: false,
  pauseKind: null,
  pauseMessage: null,
  busyWaiting: false,
  showBusyMessage: false,
  notice: null,
  enqueueSeq: 0,
};

export const UPLOAD_ERROR_MESSAGES: Record<string, string> = {
  'too-large':
    'This photo is larger than 20 MB, which is the maximum the site accepts. Export a smaller copy and upload that instead.',
  type: 'That file isn’t an image type the site accepts: JPEG, PNG, WebP, AVIF, or HEIC (or .ico for the site icon).',
  pixels: 'This photo declares more pixels than the site accepts. Export a smaller copy.',
  'heic-single':
    'This HEIC is stored as one large picture, and HEICs stored that way can be at most 35.6 MP. Export it as JPEG and upload that.',
  colour:
    'This photo uses a colour format the site can’t convert. Export it as JPEG and upload that.',
  'heic-alpha':
    'This HEIC has a transparent background and is too large to process with it (over 35.6 megapixels). Export it smaller than 35.6 megapixels, or as WebP.',
  'too-tall':
    'This photo is too tall and narrow for the site. Crop it and upload it again.',
  icon: 'That .ico file isn’t structured in a way the site accepts.',
  invalid: 'The upload didn’t arrive as a readable photo. Try again.',
  busy: 'The server is busy processing photos — try again in a minute.',
} satisfies Record<PreflightRefusalKind, string>;

/** The fixed message for a refusal code, or null for an unknown one. Own
 * properties only: `constructor`, `toString` and `__proto__` are unknown
 * codes, not inherited functions (the code may come from a query string). */
export const uploadErrorMessage = (code: string): string | null =>
  Object.hasOwn(UPLOAD_ERROR_MESSAGES, code)
    ? (UPLOAD_ERROR_MESSAGES[code] as string)
    : null;

export const SESSION_PAUSE_MESSAGE =
  'Your session has ended. Sign in again, then press Resume.';
export const NETWORK_PAUSE_MESSAGE = 'Couldn’t reach the server.';
export const UNAVAILABLE_PAUSE_MESSAGE = 'The site’s database is unavailable.';
export const MAY_BE_UPLOADED_MESSAGE = 'May already be uploaded. Check the library.';
export const CANCELLED_MESSAGE =
  'Cancelled while uploading — it may already be uploaded. Check the library.';
export const TIMED_OUT_MESSAGE =
  'Stopped: the upload took too long. It may already be uploaded. Check the library.';
export const ACCOUNT_CHANGED_NOTICE =
  'Photos queued under another admin’s session were discarded — add yours again.';

/** Timing knobs; `setQueueTimingForTests` shrinks them in unit tests. */
export const QUEUE_TIMING = {
  slotCheckMs: 2_000,
  // A slot check that hasn't answered by then is a network pause, so a
  // hung GET can't hold the queue's one run loop forever.
  slotCheckTimeoutMs: 15_000,
  busyVisibleLimitMs: 5 * 60_000,
  sleepStepMs: 500,
  // One upload's overall limit: a minute plus the file at a slow ~25 KB/s
  // (a 20 MB file gets ~15 minutes), after which it is stopped and the
  // queue moves on.
  uploadTimeoutBaseMs: 60_000,
  uploadMinBytesPerSecond: 25 * 1024,
};

export const uploadTimeoutMs = (sizeBytes: number): number =>
  QUEUE_TIMING.uploadTimeoutBaseMs +
  Math.ceil((sizeBytes / QUEUE_TIMING.uploadMinBytesPerSecond) * 1_000);

/** Files the queue still has to send: unsent or in flight. */
export const waitingCount = (snapshot: Pick<QueueSnapshot, 'files'>): number =>
  snapshot.files.filter(
    (entry) => entry.state === 'waiting' || entry.state === 'uploading',
  ).length;

export const setQueueTimingForTests = (timing: Partial<typeof QUEUE_TIMING>): void => {
  Object.assign(QUEUE_TIMING, timing);
};

/** Note (f): whether the pause belongs on screen for this admin — exactly
 * whether `observeAdmin(adminId)` would leave it in place. */
export const pauseVisibleFor = (
  snapshot: QueueSnapshot,
  adminId: string | null,
): boolean => {
  if (!snapshot.paused) {
    return false;
  }
  if (adminId === null || snapshot.accountId === null) {
    return true;
  }
  if (adminId === snapshot.accountId) {
    return true;
  }
  // A different admin: the pause survives only while one of the recorded
  // admin's files is still unsent, in flight, or in Resume's set (note (a)).
  return snapshot.files.some(
    (entry) => entry.state === 'waiting' || entry.state === 'uploading',
  );
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/* v8 ignore next 4 -- fires only in a real browser unload */
const onBeforeUnload = (event: BeforeUnloadEvent): void => {
  event.preventDefault();
};

export { sleep as queueSleep, onBeforeUnload as queueBeforeUnload };
