/**
 * The image worker pool (research R8 step 10): one child process per job
 * via `child_process.fork` (explicit `workerPath`, no implicit default),
 * concurrency 1, at most 4 jobs waiting. IPC carries only small JSON —
 * bytes cross the process boundary as files inside per-job `mkdtemp`
 * directories under the pool's own `tmpRoot` (emptied at creation, never
 * touched outside). A job is live from its slot reservation until the
 * continuation the caller hands over with it settles; `activeIds()` lists
 * live jobs' photo ids for the staleness sweep. A watchdog SIGKILLs a hung
 * child; `close()` drains for shutdown.
 *
 * A job settles exactly once: on the child's `'close'` (after its IPC
 * channel has drained, so a reply sent just before exit is never lost), or
 * at once when the child never started — a synchronous `fork()` throw, or
 * an async spawn error with no process. Either way the slot is freed and
 * the queue moves on, so a failed fork can neither wedge the pool nor
 * throw out of an event handler. The child gets only the environment it
 * needs (`job-failures.ts`), not the server's secrets.
 */

import { type ChildProcess, type ForkOptions, fork } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  childEnv,
  exitFailure,
  type KilledBy,
  replyOutcome,
  type WorkerReply,
} from './job-failures.js';
import { IMAGE_JOB_TIMEOUT_MS } from './limits.js';
import { type ImageJob, ImageJobError, type WorkerSuccess } from './types.js';

export const POOL_BUSY_MESSAGE =
  'The server is busy processing photos — try again in a minute.';

export const DEFAULT_MAX_QUEUED_JOBS = 4;

export interface ImagePoolOptions {
  /** The worker entry to fork: `dist/images-worker.js` in production, the TS source via tsx in tests. */
  readonly workerPath: string;
  /** The pool's own temp root; emptied at creation, never deleted outside. */
  readonly tmpRoot: string;
  /** Extra execArgv for the child (tests pass `['--import', 'tsx']`). */
  readonly execArgv?: readonly string[];
  /** The Node binary to fork with (default `process.execPath`). */
  readonly execPath?: string;
  readonly jobTimeoutMs?: number;
  readonly maxQueuedJobs?: number;
  readonly maxOldSpaceMb?: number;
  readonly log?: (message: string) => void;
  /** Test seam: the `fork` to start children with (default `child_process.fork`). */
  readonly fork?: (
    modulePath: string,
    args: string[],
    options: ForkOptions,
  ) => ChildProcess;
}

export interface PoolReservation {
  /** Runs the job (queued FIFO); rejects with a typed `ImageJobError`. */
  start(job: ImageJob): Promise<WorkerSuccess>;
  /**
   * Hands the caller's continuation to the pool: shutdown waits for it, and
   * the job directory is deleted when it settles.
   */
  handOver(continuation: Promise<unknown>): void;
  /** Releases a reservation that never got a job (a pre-flight refusal). */
  release(): void;
}

type EntryState = 'reserved' | 'queued' | 'running' | 'settled';

interface Entry {
  state: EntryState;
  interrupted: boolean;
  job: ImageJob | null;
  continuation: Promise<unknown> | null;
  resolve: (result: WorkerSuccess) => void;
  reject: (error: ImageJobError) => void;
  startPromise: Promise<WorkerSuccess> | null;
  /** Set while the entry's child runs, so close() can kill it. */
  killForClose?: () => void;
}

type Outcome = { ok: true; result: WorkerSuccess } | { ok: false; error: ImageJobError };

/** One child process run for one entry. */
interface ChildRun {
  readonly entry: Entry;
  readonly timeoutMs: number;
  child: ChildProcess | null;
  outcome: Outcome | null;
  killedBy: KilledBy;
  settled: boolean;
  watchdog: NodeJS.Timeout | null;
}

const swallow = async (promise: Promise<unknown> | null): Promise<void> => {
  if (promise !== null) {
    try {
      await promise;
    } catch {
      // the caller's continuation handles its own failures
    }
  }
};

const interruptedError = (detail: string): ImageJobError =>
  new ImageJobError('interrupted', detail);

const startFailure = (error: unknown): Outcome => ({
  ok: false,
  error: new ImageJobError('crashed', `image worker failed: ${String(error)}`),
});

const recordReply = (run: ChildRun, message: unknown): void => {
  // Boundary: the child's IPC message, produced by worker-main.ts.
  run.outcome ??= replyOutcome(message as WorkerReply);
};

const killRun = (run: ChildRun, by: KilledBy): void => {
  run.killedBy = by;
  run.child?.kill('SIGKILL');
};

export class ImagePool {
  private readonly options: ImagePoolOptions;
  private readonly capacity: number;
  private readonly live = new Set<Entry>();
  private readonly queue: Entry[] = [];
  private readonly idleWaiters: (() => void)[] = [];
  private running: Entry | null = null;
  private closed = false;
  private readonly log: (message: string) => void;

  constructor(options: ImagePoolOptions) {
    this.options = options;
    this.capacity = 1 + (options.maxQueuedJobs ?? DEFAULT_MAX_QUEUED_JOBS);
    this.log = options.log ?? ((message) => console.warn(message));
    // Leftovers in the pool's own root can only come from a crash of the
    // same owner; outside it, nothing is ever deleted.
    rmSync(options.tmpRoot, { recursive: true, force: true });
    mkdirSync(options.tmpRoot, { recursive: true, mode: 0o700 });
  }

  /** A fresh per-job directory (mode 0700) for the streamed upload. */
  async createJobDir(): Promise<string> {
    const dir = await mkdtemp(join(this.options.tmpRoot, 'job-'));
    await chmod(dir, 0o700);
    return dir;
  }

  /** Free queue slots; 0 from the moment `close()` starts (research R8). */
  slotsFree(): number {
    return this.closed ? 0 : Math.max(0, this.capacity - this.live.size);
  }

  /** Photo ids of live jobs — reserved through continuation-settled. */
  activeIds(): string[] {
    const ids: string[] = [];
    for (const entry of this.live) {
      if (entry.job !== null) {
        ids.push(entry.job.photoId);
      }
    }
    return ids;
  }

  /** Null when the queue is full or the pool is closed ("busy"). */
  reserve(): PoolReservation | null {
    if (this.closed || this.live.size >= this.capacity) {
      return null;
    }
    const entry: Entry = {
      state: 'reserved',
      interrupted: false,
      job: null,
      continuation: null,
      resolve: () => undefined,
      reject: () => undefined,
      startPromise: null,
    };
    this.live.add(entry);
    return {
      start: (job) => this.startEntry(entry, job),
      handOver: (continuation) => {
        entry.continuation = continuation;
      },
      release: () => this.releaseEntry(entry),
    };
  }

  private releaseEntry(entry: Entry): void {
    if (entry.state === 'reserved') {
      this.dropLive(entry);
    }
  }

  private dropLive(entry: Entry): void {
    this.live.delete(entry);
    if (this.live.size === 0) {
      for (const wake of this.idleWaiters.splice(0)) {
        wake();
      }
    }
  }

  /** Resolves once no job is live (every reservation released or settled). */
  private whenIdle(): Promise<void> {
    if (this.live.size === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private startEntry(entry: Entry, job: ImageJob): Promise<WorkerSuccess> {
    if (entry.state !== 'reserved') {
      return Promise.reject(
        new ImageJobError('crashed', 'reservation already started or released'),
      );
    }
    entry.job = job;
    const promise = new Promise<WorkerSuccess>((resolve, reject) => {
      entry.resolve = resolve;
      entry.reject = reject;
    });
    entry.startPromise = promise;
    void this.finalizeWhenSettled(entry);
    if (this.closed || entry.interrupted) {
      entry.state = 'settled';
      entry.reject(interruptedError('started after the shutdown drain began'));
      return promise;
    }
    entry.state = 'queued';
    this.queue.push(entry);
    this.pump();
    return promise;
  }

  private async finalizeWhenSettled(entry: Entry): Promise<void> {
    await swallow(entry.startPromise);
    // handOver is called synchronously after start() in the upload action,
    // so by settlement time the continuation (which chains on the start
    // promise) is attached whenever there is one.
    await swallow(entry.continuation);
    if (entry.job !== null) {
      await rm(entry.job.jobDir, { recursive: true, force: true }).catch((error) =>
        this.log(`image pool: could not remove job dir: ${String(error)}`),
      );
    }
    this.dropLive(entry);
  }

  private pump(): void {
    if (this.running !== null) {
      return;
    }
    const entry = this.queue.shift();
    if (entry === undefined) {
      return;
    }
    this.running = entry;
    entry.state = 'running';
    this.runChild(entry);
  }

  private forkChild(): ChildProcess {
    return (this.options.fork ?? fork)(this.options.workerPath, [], {
      env: childEnv(process.env),
      execArgv: [
        ...(this.options.execArgv ?? []),
        `--max-old-space-size=${this.options.maxOldSpaceMb ?? 512}`,
      ],
      execPath: this.options.execPath ?? process.execPath,
      serialization: 'json',
    });
  }

  private runChild(entry: Entry): void {
    const run: ChildRun = {
      entry,
      timeoutMs: this.options.jobTimeoutMs ?? IMAGE_JOB_TIMEOUT_MS,
      child: null,
      outcome: null,
      killedBy: null,
      settled: false,
      watchdog: null,
    };
    let child: ChildProcess;
    try {
      child = this.forkChild();
    } catch (error) {
      run.outcome = startFailure(error);
      this.settleRun(run, null, null);
      return;
    }
    run.child = child;
    run.watchdog = setTimeout(() => killRun(run, 'watchdog'), run.timeoutMs);
    entry.killForClose = () => killRun(run, 'close');
    child.on('message', (message: unknown) => recordReply(run, message));
    child.on('error', (error) => this.onChildError(run, error));
    child.on('close', (code, signal) => this.settleRun(run, code, signal));
    // A spawn that failed without throwing (EMFILE/ENFILE return before the
    // IPC channel exists, so there is no `send`) has no pid; its 'error',
    // always emitted on the next tick, settles it in onChildError.
    if (child.pid !== undefined) {
      child.send({ job: entry.job });
    }
  }

  /**
   * A spawn failure has no process and never emits 'exit' (nor, for
   * EMFILE/ENFILE, 'close'), so it settles here. Any other error (a failed
   * send to a dying child) is recorded, and the 'close' that follows
   * settles the job.
   */
  private onChildError(run: ChildRun, error: Error): void {
    run.outcome ??= startFailure(error);
    if (run.child?.pid === undefined) {
      this.settleRun(run, null, null);
    }
  }

  private settleRun(
    run: ChildRun,
    code: number | null,
    signal: NodeJS.Signals | null,
  ): void {
    if (run.settled) {
      return;
    }
    run.settled = true;
    if (run.watchdog !== null) {
      clearTimeout(run.watchdog);
    }
    const { entry } = run;
    entry.killForClose = undefined;
    entry.state = 'settled';
    this.running = null;
    const outcome: Outcome = run.outcome ?? {
      ok: false,
      error: exitFailure(run.killedBy, code, signal, run.timeoutMs),
    };
    if (outcome.ok) {
      entry.resolve(outcome.result);
    } else {
      entry.reject(outcome.error);
    }
    this.pump();
  }

  /**
   * Shutdown drain: refuses new reservations (slotsFree() stays 0), fails
   * queued jobs and un-started reservations as `interrupted`, waits until
   * no job is live — including a reservation made before close() whose
   * start() comes after it, so its continuation and job-dir removal finish
   * before shutdown proceeds — and kills the running child after
   * `killRunningAfterMs` (default 20 s, research R8 step 10).
   */
  async close(options: { killRunningAfterMs?: number } = {}): Promise<void> {
    if (this.closed) {
      await this.whenIdle();
      return;
    }
    this.closed = true;
    for (const entry of this.queue.splice(0)) {
      entry.state = 'settled';
      entry.reject(interruptedError('queued when the shutdown drain began'));
    }
    for (const entry of this.live) {
      if (entry.state === 'reserved') {
        entry.interrupted = true;
      }
    }
    const killTimer = setTimeout(
      () => this.running?.killForClose?.(),
      options.killRunningAfterMs ?? 20_000,
    );
    await this.whenIdle();
    clearTimeout(killTimer);
  }
}
