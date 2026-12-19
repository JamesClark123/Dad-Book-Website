/**
 * Pool semantics (research R8 step 10), driven with a fake worker child so
 * no test here decodes an image; the real worker runs in worker.test.ts and
 * the budget suite.
 */

import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { type ChildProcess, fork } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImagePool } from '../pool.js';
import {
  IMAGE_JOB_FAILURE_MESSAGES,
  ImageJobError,
  type ImageJob,
  type WorkerSuccess,
} from '../types.js';

const FAKE_WORKER = join(import.meta.dirname, 'fixtures', 'fake-worker.mjs');

const roots: string[] = [];
const makePool = async (
  options: Partial<ConstructorParameters<typeof ImagePool>[0]> = {},
): Promise<ImagePool> => {
  const tmpRoot = join(await mkdtemp(join(tmpdir(), 'tms-pool-')), 'root');
  roots.push(tmpRoot);
  return new ImagePool({
    workerPath: FAKE_WORKER,
    tmpRoot,
    log: () => undefined,
    ...options,
  });
};

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

const jobFor = async (pool: ImagePool, photoId: string): Promise<ImageJob> => {
  const jobDir = await pool.createJobDir();
  const inputPath = join(jobDir, 'input');
  await writeFile(inputPath, 'bytes');
  return {
    photoId,
    jobDir,
    inputPath,
    pipeline: 'raster',
    contentType: 'image/jpeg',
    convertP3: false,
    shareBackground: '#000000',
  };
};

/** reserve + start + handOver, the way the upload action composes them. */
const submit = async (
  pool: ImagePool,
  photoId: string,
): Promise<{ result: Promise<WorkerSuccess>; settled: Promise<unknown> }> => {
  const reservation = pool.reserve();
  if (reservation === null) {
    throw new Error('unexpected busy');
  }
  const job = await jobFor(pool, photoId);
  const result = reservation.start(job);
  const settled = result.then(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
  reservation.handOver(settled);
  return { result, settled };
};

describe('ImagePool', () => {
  it('runs one job at a time, a fresh process per job, and the 6th concurrent request is busy', async () => {
    const pool = await makePool();
    const first = await submit(pool, 'ok-1');
    const second = await submit(pool, 'ok-2');
    const more = [
      await submit(pool, 'ok-3'),
      await submit(pool, 'ok-4'),
      await submit(pool, 'ok-5'),
    ];
    expect(pool.slotsFree()).toBe(0);
    expect(pool.reserve()).toBeNull(); // the 6th concurrent request: busy

    const results = [
      await first.result,
      await second.result,
      ...(await Promise.all(more.map((s) => s.result))),
    ] as (WorkerSuccess & { pid?: number })[];
    const pids = new Set(results.map((result) => result.pid));
    expect(pids.size).toBe(5); // a fresh process per job
    await vi.waitFor(() => expect(pool.slotsFree()).toBe(5));
    await pool.close();
  });

  it('reports activeIds from reservation until the continuation settles', async () => {
    const pool = await makePool();
    let releaseContinuation: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseContinuation = resolve;
    });
    const reservation = pool.reserve();
    expect(reservation).not.toBeNull();
    if (reservation === null) {
      return;
    }
    const job = await jobFor(pool, 'ok-live');
    const started = reservation.start(job);
    const continuation = started.then(async () => {
      await gate; // the "ready transaction" still running after the child exited
    });
    reservation.handOver(continuation);
    await started;
    expect(pool.activeIds()).toEqual(['ok-live']); // child done, continuation not
    releaseContinuation();
    await continuation;
    await vi.waitFor(() => expect(pool.activeIds()).toEqual([]));
    await pool.close();
  });

  it('a failing child surfaces as a typed failure while the pool keeps serving', async () => {
    const pool = await makePool();
    const failing = await submit(pool, 'fail-1');
    await expect(failing.result).rejects.toMatchObject({
      name: 'ImageJobError',
      kind: 'decode-failed',
    });
    const ok = await submit(pool, 'ok-after-fail');
    await expect(ok.result).resolves.toMatchObject({ width: 1 });
    await pool.close();
  });

  it('a child that exits without answering is a crash, not a hang', async () => {
    const pool = await makePool();
    const crashed = await submit(pool, 'exit-1');
    await expect(crashed.result).rejects.toMatchObject({ kind: 'crashed' });
    await pool.close();
  });

  it('a hung child is SIGKILLed at the job timeout as a typed timeout failure, and the next job runs', async () => {
    // The watchdog covers child start-up too, and the queued job gets the
    // same timeout: 2 s keeps a loaded host's slow fork of the trivial
    // 'ok-next' child from timing out as well (0.3 s did, under load).
    const pool = await makePool({ jobTimeoutMs: 2_000 });
    const hung = await submit(pool, 'hang-1');
    const queued = await submit(pool, 'ok-next');
    await expect(hung.result).rejects.toMatchObject({
      kind: 'timeout',
      detail: 'processing timed out after 2 s',
    });
    await expect(queued.result).resolves.toMatchObject({ width: 1 });
    await pool.close();
  });

  it('a child aborted by SIGABRT (V8 heap limit) is an out-of-memory failure', async () => {
    const pool = await makePool();
    const aborted = await submit(pool, 'abort-1');
    await expect(aborted.result).rejects.toMatchObject({ kind: 'out-of-memory' });
    await pool.close();
  });

  it('a failure carries the fixed user-facing message, with the library text only in detail', async () => {
    const pool = await makePool();
    const failing = await submit(pool, 'fail-msg');
    const error = await failing.result.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ImageJobError);
    if (error instanceof ImageJobError) {
      expect(error.message).toBe(IMAGE_JOB_FAILURE_MESSAGES['decode-failed']);
      expect(error.detail).toBe('nope at /tmp/job-x/input');
    }
    await pool.close();
  });

  it('the child gets no server secrets, only what it needs', async () => {
    process.env.TMS_POOL_TEST_SECRET = 'do-not-leak';
    try {
      const pool = await makePool();
      const job = await submit(pool, 'env-1');
      const result = (await job.result) as WorkerSuccess & { envKeys: string[] };
      expect(result.envKeys).toContain('TMS_IMAGE_WORKER');
      expect(result.envKeys).toContain('PATH');
      expect(result.envKeys).not.toContain('TMS_POOL_TEST_SECRET');
      await pool.close();
    } finally {
      delete process.env.TMS_POOL_TEST_SECRET;
    }
  });

  it('no job directory survives success or failure', async () => {
    const pool = await makePool();
    const ok = await submit(pool, 'ok-1');
    const fail = await submit(pool, 'fail-2');
    await ok.settled;
    await fail.settled;
    await vi.waitFor(async () => {
      const root = pool.activeIds(); // drain
      expect(root).toEqual([]);
    });
    await pool.close();
    const tmpRoot = roots[roots.length - 1];
    if (tmpRoot !== undefined) {
      expect(await readdir(tmpRoot)).toEqual([]);
    }
  });

  it('a released reservation frees its slot and deletes nothing it does not own', async () => {
    const pool = await makePool();
    const jobDir = await pool.createJobDir();
    const reservation = pool.reserve();
    expect(pool.slotsFree()).toBe(4);
    reservation?.release();
    expect(pool.slotsFree()).toBe(5);
    expect(existsSync(jobDir)).toBe(true); // the refusal path's finally owns it
    await pool.close();
  });

  it('close() fails queued jobs and unhanded reservations, reports zero slots even once empty, and interrupts the running child', async () => {
    const pool = await makePool({ jobTimeoutMs: 60_000 });
    const running = await submit(pool, 'hang-1'); // occupies the child
    const queued = await submit(pool, 'ok-queued');
    const reservedOnly = pool.reserve();
    expect(reservedOnly).not.toBeNull();

    const closing = pool.close({ killRunningAfterMs: 200 });
    expect(pool.slotsFree()).toBe(0);
    expect(pool.reserve()).toBeNull();

    await expect(queued.result).rejects.toMatchObject({ kind: 'interrupted' });
    if (reservedOnly !== null) {
      const job = await jobFor(pool, 'ok-late');
      await expect(reservedOnly.start(job)).rejects.toMatchObject({
        kind: 'interrupted',
      });
    }
    await expect(running.result).rejects.toMatchObject({ kind: 'interrupted' });
    await closing;
    expect(pool.slotsFree()).toBe(0); // stays zero after the drain
  });

  it('close() waits for a continuation still running after its child exited', async () => {
    const pool = await makePool();
    let finishContinuation: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      finishContinuation = resolve;
    });
    const reservation = pool.reserve();
    if (reservation === null) {
      throw new Error('unexpected busy');
    }
    const started = reservation.start(await jobFor(pool, 'ok-drain'));
    let continuationSettled = false;
    const continuation = started.then(async () => {
      await gate;
      continuationSettled = true;
    });
    reservation.handOver(continuation);
    await started;
    let closed = false;
    const closing = pool.close().then(() => {
      closed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(closed).toBe(false); // still draining the continuation
    finishContinuation();
    await closing;
    expect(continuationSettled).toBe(true);
  });

  it('two pools with separate tmpRoots run jobs concurrently in one process and both succeed', async () => {
    const poolA = await makePool();
    const poolB = await makePool();
    const a = await submit(poolA, 'slow-150-a');
    const b = await submit(poolB, 'slow-150-b');
    const [resultA, resultB] = await Promise.all([a.result, b.result]);
    expect(resultA.width).toBe(1);
    expect(resultB.width).toBe(1);
    await Promise.all([poolA.close(), poolB.close()]);
  });

  it('empties its own tmpRoot at creation and never touches outside it', async () => {
    const parent = await mkdtemp(join(tmpdir(), 'tms-pool-outer-'));
    roots.push(parent);
    const tmpRoot = join(parent, 'pool');
    const outside = join(parent, 'keep.txt');
    await writeFile(outside, 'precious');
    const stale = join(tmpRoot, 'stale');
    await (await import('node:fs/promises')).mkdir(stale, { recursive: true });
    const pool = new ImagePool({
      workerPath: FAKE_WORKER,
      tmpRoot,
      log: () => undefined,
    });
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(outside)).toBe(true);
    await pool.close();
  });

  it('close() waits for a reservation made before it whose start() comes after it', async () => {
    const pool = await makePool();
    const reservation = pool.reserve();
    if (reservation === null) {
      throw new Error('unexpected busy');
    }
    let closed = false;
    const closing = pool.close().then(() => {
      closed = true;
    });
    // The upload action awaits its row insert between reserve() and start().
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(closed).toBe(false);
    let finishContinuation: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      finishContinuation = resolve;
    });
    const started = reservation.start(await jobFor(pool, 'ok-late'));
    reservation.handOver(started.catch(() => gate));
    await expect(started).rejects.toMatchObject({ kind: 'interrupted' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(closed).toBe(false); // its continuation (markPhotoFailed) still runs
    finishContinuation();
    await closing;
    expect(closed).toBe(true);
    await pool.close(); // a second close() resolves at once
  });

  it('exposes ImageJobError with its kind', () => {
    const error = new ImageJobError('timeout', 'processing timed out');
    expect(error.name).toBe('ImageJobError');
    expect(error.kind).toBe('timeout');
  });
});

describe('fork failures neither wedge the pool nor escape it', () => {
  it('a synchronous fork() throw fails the job as crashed and the queue moves on', async () => {
    // A NUL byte in an argument makes child_process throw before spawning.
    const pool = await makePool({ execArgv: ['--bad\0arg'] });
    const first = await submit(pool, 'ok-1');
    const second = await submit(pool, 'ok-2');
    await expect(first.result).rejects.toMatchObject({ kind: 'crashed' });
    await expect(second.result).rejects.toMatchObject({ kind: 'crashed' });
    await vi.waitFor(() => expect(pool.slotsFree()).toBe(5));
    await pool.close();
  });

  it('an async spawn error (no process, no exit event) fails the job and frees the slot', async () => {
    const pool = await makePool({ execPath: join(tmpdir(), 'no-such-node-binary') });
    const first = await submit(pool, 'ok-1');
    const second = await submit(pool, 'ok-2');
    await expect(first.result).rejects.toMatchObject({
      kind: 'crashed',
      detail: expect.stringContaining('ENOENT'),
    });
    await expect(second.result).rejects.toMatchObject({ kind: 'crashed' });
    await vi.waitFor(() => expect(pool.slotsFree()).toBe(5));
    await pool.close();
  });

  it('a nonexistent workerPath fails the job as crashed and close() returns', async () => {
    const pool = await makePool({ workerPath: join(tmpdir(), 'no-such-worker.mjs') });
    const job = await submit(pool, 'ok-1');
    await expect(job.result).rejects.toMatchObject({ kind: 'crashed' });
    await pool.close();
    expect(pool.slotsFree()).toBe(0);
  });
});

/**
 * What `fork()` returns on EMFILE/ENFILE: Node's spawn bails out before the
 * IPC channel is set up, so the child has no pid and no `send`, and the
 * spawn error arrives as an 'error' event on the next tick.
 */
const fdExhaustedChild = (): ChildProcess => {
  const child = Object.assign(new EventEmitter(), { pid: undefined, kill: () => false });
  const error = Object.assign(new Error('spawn EMFILE'), { code: 'EMFILE', errno: -24 });
  process.nextTick(() => child.emit('error', error));
  // Boundary: a stand-in for the partial ChildProcess Node returns here.
  return child as unknown as ChildProcess;
};

describe('a pid-less, send-less child (fd exhaustion) fails its job without throwing', () => {
  it('on the direct start path: start() does not throw and the job fails as crashed', async () => {
    const pool = await makePool({ fork: fdExhaustedChild });
    const job = await submit(pool, 'ok-1'); // threw "child.send is not a function"
    await expect(job.result).rejects.toMatchObject({
      kind: 'crashed',
      detail: expect.stringContaining('EMFILE'),
    });
    await vi.waitFor(() => expect(pool.slotsFree()).toBe(5));
    await pool.close();
    const tmpRoot = roots[roots.length - 1];
    if (tmpRoot !== undefined) {
      expect(await readdir(tmpRoot)).toEqual([]); // its job dir is gone too
    }
  });

  it("on the queued path started from the previous child's 'close': no uncaught throw, the queue moves on", async () => {
    const uncaught: unknown[] = [];
    const recordUncaught = (error: unknown) => uncaught.push(error);
    process.on('uncaughtException', recordUncaught);
    try {
      let forks = 0;
      const pool = await makePool({
        fork: (modulePath, args, options) =>
          ++forks === 2 ? fdExhaustedChild() : fork(modulePath, args, options),
      });
      const running = await submit(pool, 'slow-200-a');
      const queued = await submit(pool, 'ok-queued'); // forked from running's 'close'
      const after = await submit(pool, 'ok-after');
      await expect(running.result).resolves.toMatchObject({ width: 1 });
      await expect(queued.result).rejects.toMatchObject({
        kind: 'crashed',
        detail: expect.stringContaining('EMFILE'),
      });
      await expect(after.result).resolves.toMatchObject({ width: 1 });
      expect(forks).toBe(3);
      expect(uncaught).toEqual([]); // the 'close' handler threw "child.send is not a function"
      await vi.waitFor(() => expect(pool.slotsFree()).toBe(5));
      await pool.close();
    } finally {
      process.off('uncaughtException', recordUncaught);
    }
  });
});

describe('the real worker child', () => {
  it('exits when its parent disconnects (no orphans)', async () => {
    const child = fork(join(import.meta.dirname, '..', 'worker-main.ts'), [], {
      env: { ...process.env, TMS_IMAGE_WORKER: '1' },
      execArgv: ['--import', 'tsx'],
      serialization: 'json',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    await new Promise((resolve) => setTimeout(resolve, 1500)); // let tsx load
    const exited = new Promise<void>((resolve) => child.on('exit', () => resolve()));
    child.disconnect();
    await expect(
      Promise.race([
        exited.then(() => 'exited'),
        new Promise((resolve) => setTimeout(() => resolve('still-running'), 4000)),
      ]),
    ).resolves.toBe('exited');
  }, 20_000);
});
