/**
 * How an image job's failure is classified (research R8 step 10), on both
 * sides of the process boundary. The child turns a thrown error into a
 * reply (`decode-failed`, `too-tall` for a source the derivative ladder
 * can't encode, or `out-of-memory` when the error is one of the known
 * WASM/V8 allocation failures). The pool turns a child that ended
 * without a reply into a typed `ImageJobError`: killed by the watchdog →
 * `timeout`, by shutdown → `interrupted`, by SIGKILL from outside (the
 * kernel OOM killer) or SIGABRT (V8's heap-limit abort) → `out-of-memory`,
 * anything else → `crashed`. Messages are the fixed user-facing copy;
 * the raw text goes in `detail` for the server log.
 */

import { TooTallForLadderError } from './derivatives.js';
import { ImageJobError, type WorkerSuccess } from './types.js';

export type WorkerFailureKind = 'decode-failed' | 'out-of-memory' | 'too-tall';

export type WorkerReply =
  | { readonly ok: true; readonly result: WorkerSuccess }
  | {
      readonly ok: false;
      readonly error: { readonly kind: WorkerFailureKind; readonly message: string };
    };

/**
 * Allocation failures surfaced as ordinary errors: emscripten's abort and
 * grow failures, Node's ArrayBuffer allocation failure, V8's heap limit,
 * and libheif's own "Memory allocation error".
 */
const OUT_OF_MEMORY_PATTERN =
  /out of memory|\bOOM\b|Cannot enlarge memory|Maximum memory size|allocation failed|Memory allocation error/i;

const workerFailureKind = (error: unknown, message: string): WorkerFailureKind => {
  if (error instanceof TooTallForLadderError) {
    return 'too-tall';
  }
  return OUT_OF_MEMORY_PATTERN.test(message) ? 'out-of-memory' : 'decode-failed';
};

export const failureReply = (error: unknown): WorkerReply => {
  const message = error instanceof Error ? error.message : String(error);
  return { ok: false, error: { kind: workerFailureKind(error, message), message } };
};

/** The child's reply as a typed pool outcome. */
export const replyOutcome = (
  reply: WorkerReply,
): { ok: true; result: WorkerSuccess } | { ok: false; error: ImageJobError } =>
  reply.ok
    ? { ok: true, result: reply.result }
    : { ok: false, error: new ImageJobError(reply.error.kind, reply.error.message) };

export type KilledBy = 'watchdog' | 'close' | null;

/** A child that ended without replying, as a typed failure. */
export const exitFailure = (
  killedBy: KilledBy,
  code: number | null,
  signal: NodeJS.Signals | null,
  timeoutMs: number,
): ImageJobError => {
  if (killedBy === 'watchdog') {
    return new ImageJobError(
      'timeout',
      `processing timed out after ${timeoutMs / 1000} s`,
    );
  }
  if (killedBy === 'close') {
    return new ImageJobError('interrupted', 'killed by the shutdown drain');
  }
  const exit = `code ${code ?? 'null'}, signal ${signal ?? 'null'}`;
  if (signal === 'SIGKILL' || signal === 'SIGABRT') {
    return new ImageJobError('out-of-memory', `image worker killed (${exit})`);
  }
  return new ImageJobError('crashed', `image worker exited unexpectedly (${exit})`);
};

/**
 * The child's environment: only what Node, sharp/libvips, and the worker
 * guard need, so the parent's secrets (DATABASE_URL, …) don't reach it.
 * NODE_V8_COVERAGE is dropped too: under vitest it would make the child
 * collect coverage nobody reads and inflate its measured RSS.
 */
const PASSED_ENV_KEYS = new Set(['PATH', 'TMPDIR', 'TMP', 'TEMP', 'LD_LIBRARY_PATH']);
const PASSED_ENV_PREFIXES = ['NODE_', 'VIPS_'];

const isPassedToChild = (key: string): boolean =>
  key !== 'NODE_V8_COVERAGE' &&
  (PASSED_ENV_KEYS.has(key) ||
    PASSED_ENV_PREFIXES.some((prefix) => key.startsWith(prefix)));

export const childEnv = (parentEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = { TMS_IMAGE_WORKER: '1' };
  for (const [key, value] of Object.entries(parentEnv)) {
    if (value !== undefined && isPassedToChild(key)) {
      env[key] = value;
    }
  }
  return env;
};
