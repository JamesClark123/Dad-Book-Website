/**
 * Test-support: runs one job through the real worker process (the esbuild
 * bundle, as production ships it) via a fresh pool — used by the memory
 * budget and perf suites.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ImagePool } from '../pool.js';
import type { WorkerSuccess } from '../types.js';
import { bundledWorkerPath } from './bundle-worker.js';

const cleanups: string[] = [];

export const cleanupRealWorkerRuns = async (): Promise<void> => {
  await Promise.all(
    cleanups.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
};

export const runThroughRealWorker = async (
  bytes: Buffer,
  photoId: string,
): Promise<WorkerSuccess> => {
  const tmpRoot = join(await mkdtemp(join(tmpdir(), 'tms-budget-')), 'root');
  cleanups.push(tmpRoot);
  const pool = new ImagePool({
    workerPath: await bundledWorkerPath(),
    tmpRoot,
    log: () => undefined,
  });
  try {
    const reservation = pool.reserve();
    if (reservation === null) {
      throw new Error('fresh pool refused a reservation');
    }
    const jobDir = await pool.createJobDir();
    const inputPath = join(jobDir, 'input');
    await writeFile(inputPath, bytes);
    const result = reservation.start({
      photoId,
      jobDir,
      inputPath,
      pipeline: 'heic',
      contentType: 'image/heic',
      convertP3: true,
      shareBackground: '#100d08',
    });
    reservation.handOver(result.catch(() => undefined));
    return await result;
  } finally {
    await pool.close();
  }
};
