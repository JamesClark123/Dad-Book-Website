/**
 * `dist/cli/images-selftest.js` (T021): proves the pruned runtime image can
 * actually process photos — two embedded tiny fixtures (a JPEG and a HEIC
 * grid, selftest-fixtures.ts) run through the real pool with the bundled
 * `dist/images-worker.js` and an own-`mkdtemp` tmpRoot. Exit 0 only if both
 * produce derivatives.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ImagePool } from '@tms/images';
import { SELFTEST_HEIC, SELFTEST_JPEG } from './selftest-fixtures.js';
import { selftestFailureLine } from './selftest-report.js';

const here = dirname(fileURLToPath(import.meta.url));
const tmpRoot = await mkdtemp(join(tmpdir(), 'tms-images-selftest-'));

const pool = new ImagePool({
  workerPath: join(here, '..', 'images-worker.js'),
  tmpRoot,
});

const runFixture = async (
  name: string,
  bytes: Uint8Array,
  pipeline: 'raster' | 'heic',
  contentType: 'image/jpeg' | 'image/heic',
): Promise<boolean> => {
  const reservation = pool.reserve();
  if (reservation === null) {
    console.error(`${name}: the pool refused a reservation`);
    return false;
  }
  const jobDir = await pool.createJobDir();
  const inputPath = join(jobDir, 'input');
  await writeFile(inputPath, bytes);
  try {
    const result = await reservation.start({
      photoId: `selftest-${name}`,
      jobDir,
      inputPath,
      pipeline,
      contentType,
      convertP3: false,
      shareBackground: '#100d08',
    });
    if (result.derivatives.length === 0) {
      console.error(`${name}: the worker produced no derivatives`);
      return false;
    }
    if (!result.oomScoreAdjSet) {
      // Research R8: the built image must never silently lose the property
      // that an out-of-memory kills only the job's child process.
      console.error(`${name}: the worker could not raise oom_score_adj`);
      return false;
    }
    console.log(
      `${name}: ok (${result.width}x${result.height}, ${result.derivatives.length} derivatives)`,
    );
    return true;
  } catch (error) {
    console.error(selftestFailureLine(name, error));
    return false;
  }
};

const jpegOk = await runFixture('jpeg', SELFTEST_JPEG, 'raster', 'image/jpeg');
const heicOk = await runFixture('heic', SELFTEST_HEIC, 'heic', 'image/heic');

await pool.close({ killRunningAfterMs: 1_000 });
await rm(tmpRoot, { recursive: true, force: true });
process.exit(jpegOk && heicOk ? 0 : 1);
